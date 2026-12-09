'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Info, Plus, SlidersHorizontal } from 'lucide-react';
import { toast } from 'sonner';
import AllItems from './ItemGrid';
import { Item, Category, Loan, Reservation, Announcement } from '@prisma/client';
import CustomItemDialog from './CustomItemDialog';
import CatalogueFilters, { type SortMode } from './CatalogueFilters';
import FilterFlyout from './FilterFlyout';
import { Button } from '@/components/ui/button';
import { SearchInput } from '@/components/ui/search-input';
import { Drawer, DrawerContent, DrawerTitle } from '@/components/ui/drawer';
import { CountBadge } from '@/components/ui/count-badge';
import { EmptyState } from '@/components/ui/empty-state';
import { useCart } from '@/contexts/CartContext';
import { useAvailabilities } from '@/hooks/useAvailabilities';
import TemplateSection from './TemplateSection';

interface ItemWithRelations extends Item {
  categories: Category[];
  reservations?: (Reservation & { loan: Loan })[];
  announcements: Announcement[];
  /** Bookings within the rolling window; drives the "Suosituimmat" sort. */
  popularity?: number;
  locationPath?: string | null;
}

// Finnish collation: ä/å/ö sort at the END of the alphabet, not next to a/o.
// The DB collation can't be relied on for this, so order client-side instead.
const fiCollator = new Intl.Collator('fi');

// Cards rendered per step of the infinite scroll. Each card is an image plus
// availability, which is what makes painting the whole kalusto at once slow.
const PAGE_SIZE = 50;

interface ItemBrowserProps {
  items: ItemWithRelations[];
  categories: Category[];
  showCustomItemLink?: boolean;
  renderItems?: (items: ItemWithRelations[]) => React.ReactNode;
  /** Optional content pinned inline at the right end of the search row (the
   *  chosen loan dates), so it stays visible while items scroll without
   *  costing the sticky header a line of its own. */
  headerSlot?: React.ReactNode;
  /** Show the "Valmiit setit" chips. Off in browse mode, which has no cart to
   *  add them to and no chosen dates to check availability against. */
  showTemplates?: boolean;
}

export default function ItemBrowser({
  items,
  categories,
  showCustomItemLink = false,
  renderItems,
  headerSlot,
  showTemplates = false,
}: ItemBrowserProps) {
  const [search, setSearch] = useState('');
  // `selected` drives the filter (empty = "Kaikki"); `remembered` holds what
  // "Kaikki" replaced, so pressing it again restores that selection. They move
  // together, hence one state rather than two.
  const [{ selected: selectedCategories, remembered: rememberedCategories }, setCategoryFilter] =
    useState<{ selected: string[]; remembered: string[] }>({ selected: [], remembered: [] });
  const [sortBy, setSortBy] = useState<SortMode>('popular');
  const [dialogOpen, setDialogOpen] = useState(false);
  // Seeds the oma kama dialog's name field: the search that found nothing, or
  // empty when it is opened from the "klikkaa tästä" line.
  const [customName, setCustomName] = useState('');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const {
    addToCart,
    state: { items: cartItems },
  } = useCart();
  const { availabilities } = useAvailabilities();

  // Only autofocus on devices with a precise pointer (desktop/kiosk with a real
  // keyboard). On touch devices autofocusing pops up the on-screen keyboard,
  // which is especially disruptive while the date picker is on screen.
  useEffect(() => {
    if (window.matchMedia('(pointer: fine)').matches) {
      searchRef.current?.focus({ preventScroll: true });
    }
  }, []);

  // Escape clears the search and refocuses it from anywhere on the page — but
  // not while a dialog/drawer is open, so Escape can still close those instead.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (document.querySelector('[role="dialog"][data-state="open"]')) return;
      setSearch('');
      searchRef.current?.focus({ preventScroll: true });
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);

  const openCustomItem = (name: string) => {
    setCustomName(name);
    setDialogOpen(true);
  };

  const toggleCategory = (name: string) => {
    setCategoryFilter(({ selected, remembered }) => {
      const next = selected.includes(name)
        ? selected.filter((c) => c !== name)
        : [...selected, name];
      // Emptying the selection is the same as pressing "Kaikki" — remember what
      // it held so the toggle can put it back.
      return { selected: next, remembered: next.length === 0 ? selected : remembered };
    });
  };

  const toggleAllCategories = () => {
    setCategoryFilter(({ selected, remembered }) =>
      selected.length === 0
        ? { selected: remembered, remembered }
        : { selected: [], remembered: selected },
    );
  };

  const sortedCategories = useMemo(
    () => [...categories].sort((a, b) => fiCollator.compare(a.name, b.name)),
    [categories],
  );

  const needle = search.toLowerCase();
  const filteredItems = items
    .filter(
      (item) =>
        item.name.toLowerCase().includes(needle) ||
        (item.description?.toLowerCase().includes(needle) ?? false),
    )
    // No category picked means everything; several mean the union of them.
    .filter(
      (item) =>
        selectedCategories.length === 0 ||
        item.categories.some((cat) => selectedCategories.includes(cat.name)),
    )
    .sort((a, b) => {
      if (sortBy === 'popular') {
        const diff = (b.popularity ?? 0) - (a.popularity ?? 0);
        if (diff !== 0) return diff;
      }
      // Alphabetical for the "name" mode and as the tiebreaker for "popular".
      return fiCollator.compare(a.name, b.name);
    });

  // The whole catalogue is still in memory for search/sort; only the cards are
  // paged. A new filter starts again from the first page.
  const filterKey = `${search}|${selectedCategories.join(',')}|${sortBy}`;
  const [page, setPage] = useState({ key: filterKey, limit: PAGE_SIZE });
  const limit = page.key === filterKey ? page.limit : PAGE_SIZE;
  const shownItems = filteredItems.slice(0, limit);
  const hasMore = filteredItems.length > limit;
  const sentinelRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = sentinelRef.current;
    if (!hasMore || !el) return;
    // Re-created after every step, so a sentinel still in view (tall screen)
    // fires again on observe and keeps filling until it's pushed below.
    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) setPage({ key: filterKey, limit: limit + PAGE_SIZE });
      },
      { rootMargin: '800px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [filterKey, limit, hasMore]);

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return;
    const query = search.trim();
    if (!query) return;
    // Nothing in the kalusto answers to that name, so Enter means "then it's
    // one of my own": the dialog opens with what was typed as the name.
    // preventDefault, or the keypress that follows this keydown lands on the
    // dialog's freshly focused name field and submits the form straight away —
    // one Enter would fill the cart without ever showing the dialog.
    if (filteredItems.length === 0) {
      if (showCustomItemLink) {
        e.preventDefault();
        openCustomItem(query);
      }
      return;
    }
    if (filteredItems.length !== 1) return;
    const only = filteredItems[0];
    const current = cartItems.find((c) => c.id === only.id)?.amount ?? 0;
    if (availabilities === null) return;
    const available = availabilities[only.id]?.available ?? 0;
    if (current + 1 > available) {
      toast.warning('Ei saatavilla', {
        description: `${only.name} ei ole enempää vapaana valitulla ajanjaksolla`,
        duration: 2000,
      });
      return;
    }
    addToCart({ id: only.id, name: only.name, amount: current + 1 });
    toast.success('Lisättiin kama', {
      description: `${only.name} lisätty ostoskoriin`,
      duration: 1500,
    });
  };

  const query = search.trim();
  // The empty state quotes the query back; keep that quote short so a long one
  // can't turn into a wall of text. The dialog still gets the whole thing as
  // the kama's name.
  const shownQuery = query.length > 40 ? `${query.slice(0, 40)}…` : query;

  const showSets = showTemplates && !query && selectedCategories.length === 0;

  const filters = (
    <CatalogueFilters
      search={search}
      onSearchChange={setSearch}
      onSearchKeyDown={handleSearchKeyDown}
      sortBy={sortBy}
      onSortChange={setSortBy}
      categories={sortedCategories}
      selected={selectedCategories}
      onToggleCategory={toggleCategory}
      onToggleAll={toggleAllCategories}
      canRestore={rememberedCategories.length > 0}
    />
  );

  return (
    <>
      <div className="sticky top-16 z-30 -mx-4 flex flex-col gap-2 border-b bg-background/95 px-4 pb-3 pt-2 backdrop-blur-xs">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-3">
          {/* Search stays out here at every width; sort and categories live in
              the hover flyout on `lg`+ and in the "Suodata" sheet below it. */}
          <div className="flex items-center gap-2">
            <SearchInput
              ref={searchRef}
              placeholder="Hae kamoja"
              value={search}
              onValueChange={setSearch}
              onKeyDown={handleSearchKeyDown}
              className="flex-1 sm:w-56 sm:flex-none"
            />
            <Button
              variant="outline"
              size="sm"
              className="h-9 shrink-0 gap-1.5 lg:hidden"
              onClick={() => setFiltersOpen(true)}
            >
              <SlidersHorizontal className="h-4 w-4" />
              Suodata
              {selectedCategories.length > 0 && <CountBadge count={selectedCategories.length} />}
            </Button>
          </div>
          {showCustomItemLink && (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Info className="h-4 w-4 shrink-0 text-primary" />
              <p>
                Jos haluamaasi kamaa ei löydy,{' '}
                <button
                  type="button"
                  className="cursor-pointer font-semibold text-primary underline hover:text-primary/80"
                  onClick={() => openCustomItem('')}
                >
                  klikkaa tästä
                </button>
              </p>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2 text-sm sm:ml-auto">{headerSlot}</div>
        </div>
      </div>
      {showCustomItemLink && (
        <CustomItemDialog
          key={customName}
          initialName={customName}
          isOpen={dialogOpen}
          onClose={() => setDialogOpen(false)}
          onAdd={addToCart}
        />
      )}

      <Drawer open={filtersOpen} onOpenChange={setFiltersOpen}>
        {/* A bottom sheet rather than a side panel: the top bar is painted above
            the drawer layer, so a full-height panel would lose its first 4rem. */}
        <DrawerContent side="bottom" className="max-h-[75vh] rounded-t-xl p-0">
          {/* Header stays put; only the category list scrolls. */}
          <div className="border-b px-4 py-3">
            <DrawerTitle>Suodata</DrawerTitle>
          </div>
          <div className="flex-1 overflow-y-auto p-4">{filters}</div>
        </DrawerContent>
      </Drawer>

      <FilterFlyout badge={selectedCategories.length}>{filters}</FilterFlyout>

      <div className="pt-4">
        {/* Sets are a starting point for an empty cart, so they only lead the
            page while the catalogue is unfiltered — once you're searching or
            filtering, they'd sit between you and the results. */}
        {showSets && <TemplateSection />}
        {showSets && <h2 className="mb-3 text-lg font-semibold">Kaikki kamat</h2>}
        {filteredItems.length > 0 ? (
          renderItems ? (
            renderItems(shownItems)
          ) : (
            <AllItems items={shownItems} categories={categories} />
          )
        ) : (
          <EmptyState
            className="mt-4"
            title="Ei hakutuloksia :("
            description={query ? `Kalustosta ei löydy kamaa haulla "${shownQuery}".` : undefined}
            action={
              showCustomItemLink &&
              query && (
                <Button className="gap-2" onClick={() => openCustomItem(query)}>
                  <Plus className="h-4 w-4" />
                  Lisää omana kamana
                </Button>
              )
            }
          />
        )}
        {hasMore && <div ref={sentinelRef} aria-hidden className="h-px" />}
      </div>
    </>
  );
}
