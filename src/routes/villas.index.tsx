import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { SiteLayout } from "@/components/site/SiteLayout";
import { Reveal } from "@/components/site/Reveal";
import { VillaCard } from "@/components/site/VillaCard";
import { formatEUR, villasQuery } from "@/lib/villas";
import { SITE_NAME, computeVillaNightlyPrice } from "@/lib/site";

export const Route = createFileRoute("/villas/")({
  loader: ({ context }) => context.queryClient.ensureQueryData(villasQuery()),
  head: () => ({
    meta: [
      { title: `Nos villas en Guadeloupe — ${SITE_NAME}` },
      {
        name: "description",
        content:
          "Parcourez notre catalogue de villas avec piscine en Guadeloupe : Sainte-Anne, Le Gosier, Saint-François, Deshaies et plus.",
      },
      { property: "og:title", content: `Nos villas en Guadeloupe — ${SITE_NAME}` },
      {
        property: "og:description",
        content: "Villas avec piscine en Guadeloupe : capacité, tarifs et disponibilités.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: VillasPage,
});

type SortKey = "recent" | "price-asc" | "price-desc" | "capacity-desc";

function VillasPage() {
  const { data: villas } = useSuspenseQuery(villasQuery());
  const [search, setSearch] = useState("");
  const [minGuests, setMinGuests] = useState(0);
  const [sort, setSort] = useState<SortKey>("recent");

  const [visibleLimit, setVisibleLimit] = useState(6);

  const locations = useMemo(
    () => Array.from(new Set(villas.map((v) => v.location))).sort(),
    [villas],
  );
  const [location, setLocation] = useState("");

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    const list = villas.filter((v) => {
      if (location && v.location !== location) return false;
      if (!term) return true;
      return (
        v.name.toLowerCase().includes(term) ||
        v.location.toLowerCase().includes(term) ||
        v.description.toLowerCase().includes(term)
      );
    });
    return [...list].sort((a, b) => {
      if (sort === "recent") {
        return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
      }
      if (sort === "price-asc") return computeVillaNightlyPrice(a) - computeVillaNightlyPrice(b);
      if (sort === "price-desc") return computeVillaNightlyPrice(b) - computeVillaNightlyPrice(a);
      return b.capacity - a.capacity;
    });
  }, [villas, search, location, sort]);

  const visibleVillas = useMemo(
    () => filtered.slice(0, visibleLimit),
    [filtered, visibleLimit],
  );

  const minPrice = villas.length ? Math.min(...villas.map((v) => computeVillaNightlyPrice(v))) : 0;

  return (
    <SiteLayout>
      <section className="bg-gradient-to-b from-secondary/40 to-background">
        <div className="mx-auto w-full max-w-6xl px-4 py-14 md:py-20">
          <Reveal>
            <p className="text-xs uppercase tracking-[0.24em] text-primary">Catalogue</p>
            <h1 className="mt-2 font-display text-4xl md:text-5xl">Nos villas en Guadeloupe</h1>
            <p className="mt-4 max-w-2xl text-muted-foreground">
              {villas.length} villas soigneusement sélectionnées, avec piscine et jardin tropical, à
              partir de {formatEUR(minPrice)} la nuit. Paiement par virement bancaire, validation
              manuelle par notre équipe.
            </p>
          </Reveal>
        </div>
      </section>

      <section className="mx-auto w-full max-w-6xl px-4 pb-20">
        <Reveal>
          <div className="grid gap-4 rounded-3xl border border-border bg-card p-5 shadow-soft md:grid-cols-4">
            <label className="flex flex-col gap-1.5 text-sm">
              <span className="font-semibold">Rechercher</span>
              <div className="relative">
                <i
                  className="fa-solid fa-magnifying-glass pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
                  aria-hidden="true"
                />
                <input
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setVisibleLimit(6);
                  }}
                  placeholder="Nom, commune…"
                  className="w-full rounded-full border border-border bg-background py-2 pl-9 pr-3 outline-none transition focus:border-primary"
                />
              </div>
            </label>

            <label className="flex flex-col gap-1.5 text-sm">
              <span className="font-semibold">Commune</span>
              <select
                value={location}
                onChange={(e) => {
                  setLocation(e.target.value);
                  setVisibleLimit(6);
                }}
                className="rounded-full border border-border bg-background px-4 py-2 outline-none transition focus:border-primary"
              >
                <option value="">Toutes les communes</option>
                {locations.map((l) => (
                  <option key={l} value={l}>
                    {l}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-1.5 text-sm">
              <span className="font-semibold">Voyageurs</span>
              <select
                value={minGuests}
                onChange={(e) => {
                  setMinGuests(Number(e.target.value));
                  setVisibleLimit(6);
                }}
                className="rounded-full border border-border bg-background px-4 py-2 outline-none transition focus:border-primary"
              >
                <option value={0}>Peu importe</option>
                {[2, 4, 6, 8].map((n) => (
                  <option key={n} value={n}>
                    {n} personnes et plus
                  </option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-1.5 text-sm">
              <span className="font-semibold">Trier par</span>
              <select
                value={sort}
                onChange={(e) => {
                  setSort(e.target.value as SortKey);
                  setVisibleLimit(6);
                }}
                className="rounded-full border border-border bg-background px-4 py-2 outline-none transition focus:border-primary"
              >
                <option value="recent">Plus récentes</option>
                <option value="price-asc">Prix croissant</option>
                <option value="price-desc">Prix décroissant</option>
                <option value="capacity-desc">Capacité</option>
              </select>
            </label>
          </div>
        </Reveal>

        <p className="mt-6 text-sm text-muted-foreground">
          Affichage de {visibleVillas.length} sur {filtered.length} villa{filtered.length > 1 ? "s" : ""}
        </p>

        {filtered.length === 0 ? (
          <div className="mt-8 rounded-3xl border border-dashed border-border p-12 text-center">
            <i className="fa-solid fa-umbrella-beach text-3xl text-primary" aria-hidden="true" />
            <p className="mt-4 text-muted-foreground">
              Aucune villa ne correspond à ces critères. Essayez d'élargir votre recherche.
            </p>
          </div>
        ) : (
          <div className="mt-8 space-y-8 max-w-5xl mx-auto">
            <div className="flex flex-col gap-8">
              {visibleVillas.map((villa, i) => (
                <Reveal key={villa.id} delay={Math.min(i, 5) * 60}>
                  <VillaCard villa={villa} />
                </Reveal>
              ))}
            </div>

            {filtered.length > visibleLimit && (
              <div className="flex justify-center pt-6">
                <button
                  type="button"
                  onClick={() => setVisibleLimit((prev) => prev + 6)}
                  className="gradient-lagoon inline-flex items-center gap-2.5 rounded-full px-8 py-3.5 text-sm font-semibold text-primary-foreground shadow-lift transition-all duration-300 hover:scale-105 cursor-pointer"
                >
                  Afficher plus de villas ({filtered.length - visibleLimit} restante{filtered.length - visibleLimit > 1 ? "s" : ""})
                  <i className="fa-solid fa-chevron-down text-xs" aria-hidden="true" />
                </button>
              </div>
            )}
          </div>
        )}
      </section>
    </SiteLayout>
  );
}
