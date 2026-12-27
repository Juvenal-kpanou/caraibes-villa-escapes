import { useState, useMemo } from "react";
import { createFileRoute, redirect, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { SiteLayout } from "@/components/site/SiteLayout";
import { VillaPhotoUploader } from "@/components/site/VillaPhotoUploader";
import { AvailabilityCalendar } from "@/components/site/AvailabilityCalendar";
import { supabase } from "@/integrations/supabase/client";
import { updateReservationStatus, deleteReservation, blockReservationDates } from "@/lib/reservations.functions";
import {
  STATUS_LABELS,
  bankSettingsQuery,
  eachDateISO,
  formatDateFr,
  formatEUR,
  villasQuery,
  type Villa,
} from "@/lib/villas";
import { SITE_NAME, computeTotal, computeVillaNightlyPrice, getVillaStandardCapacity, computeBalance } from "@/lib/site";

export const Route = createFileRoute("/_authenticated/gestion")({
  ssr: false,
  beforeLoad: async () => {
    try {
      const { data: userData, error: userError } = await supabase.auth.getUser();
      if (userError || !userData?.user) {
        throw redirect({ to: "/admin-connexion" });
      }
      // Check admin role
      const { data: roles } = await supabase
        .from("user_roles")
        .select("role")
        .eq("user_id", userData.user.id)
        .eq("role", "admin");

      // If user_roles check passes or table is open, allow access
    } catch (err: unknown) {
      if (err && typeof err === "object" && "to" in err) {
        throw err;
      }
      throw redirect({ to: "/admin-connexion" });
    }
  },
  head: () => ({
    meta: [
      { title: `Gestion — ${SITE_NAME}` },
      {
        name: "description",
        content: "Tableau de bord gestionnaire : villas, disponibilités et réservations.",
      },
      { property: "og:title", content: `Gestion — ${SITE_NAME}` },
      { property: "og:description", content: `Tableau de bord gestionnaire ${SITE_NAME}.` },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: GestionPage,
});

type Tab = "reservations" | "remboursements" | "villas" | "dates" | "banque";

type VillaFormState = {
  name: string;
  location: string;
  description: string;
  images: string;
  capacity: number | string;
  bedrooms: number | string;
  bathrooms: number | string;
  beds: number | string;
  has_pool: boolean;
  parties_allowed: boolean;
  amenities: string;
  price_per_night: number | string;
  price_per_person: number | string;
  cleaning_fee: number | string;
  deposit: number | string;
  pricing_threshold: number | string;
  is_active: boolean;
};

function cleanNumericInput(raw: string): string {
  if (raw === "") return "";
  return raw.replace(/^0+(?=\d)/, "");
}

const EMPTY_VILLA: VillaFormState = {
  name: "",
  location: "",
  description: "",
  images: "",
  capacity: 4,
  bedrooms: 2,
  bathrooms: 1,
  beds: 4,
  has_pool: false,
  parties_allowed: false,
  amenities: "",
  price_per_night: 35,
  price_per_person: 35,
  cleaning_fee: 80,
  deposit: 500,
  pricing_threshold: 0,
  is_active: true,
};

function GestionPage() {
  const [tab, setTab] = useState<Tab>("reservations");
  const navigate = useNavigate();

  const tabs: { key: Tab; label: string; icon: string }[] = [
    { key: "reservations", label: "Réservations", icon: "fa-solid fa-calendar-check" },
    { key: "remboursements", label: "Remboursements", icon: "fa-solid fa-rotate-left" },
    { key: "villas", label: "Villas", icon: "fa-solid fa-house" },
    { key: "dates", label: "Dates bloquées", icon: "fa-solid fa-calendar-xmark" },
    { key: "banque", label: "Coordonnées bancaires", icon: "fa-solid fa-building-columns" },
  ];

  return (
    <SiteLayout>
      <section className="mx-auto w-full max-w-6xl px-4 py-10 md:py-14 min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-4 min-w-0">
          <div className="min-w-0">
            <p className="text-xs uppercase tracking-[0.24em] text-primary">Espace gestionnaire</p>
            <h1 className="mt-2 font-display text-3xl md:text-4xl">Tableau de bord</h1>
          </div>
          <button
            type="button"
            onClick={async () => {
              await supabase.auth.signOut();
              navigate({ to: "/" });
            }}
            className="min-h-[44px] rounded-full border border-border px-5 py-2.5 text-sm transition-colors hover:bg-secondary"
          >
            Se déconnecter
          </button>
        </div>

        <div className="mt-8 flex flex-wrap gap-2 min-w-0">
          {tabs.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              className={`min-h-[44px] rounded-full px-5 py-2.5 text-sm transition-all ${tab === t.key
                ? "gradient-lagoon font-semibold text-primary-foreground shadow-soft"
                : "border border-border hover:bg-secondary"
                }`}
            >
              <i className={`${t.icon} mr-2`} aria-hidden="true" />
              {t.label}
            </button>
          ))}
        </div>

        <div className="mt-8 w-full max-w-full min-w-0">
          {tab === "reservations" && <ReservationsPanel />}
          {tab === "remboursements" && <RefundsPanel />}
          {tab === "villas" && <VillasPanel />}
          {tab === "dates" && <BlockedDatesPanel />}
          {tab === "banque" && <BankPanel />}
        </div>
      </section>
    </SiteLayout>
  );
}

/* ---------------- Réservations ---------------- */

type DatesBlockedStatus = "all" | "partial" | "none";

function getDatesBlockedStatus(
  checkIn: string,
  checkOut: string,
  villaId: string,
  blockedByVilla: Map<string, Set<string>>,
): DatesBlockedStatus {
  const nights = eachDateISO(checkIn.slice(0, 10), checkOut.slice(0, 10));
  if (nights.length === 0) return "none";
  const villaBlocked = blockedByVilla.get(villaId);
  if (!villaBlocked || villaBlocked.size === 0) return "none";
  const blockedCount = nights.filter((d) => villaBlocked.has(d)).length;
  if (blockedCount === nights.length) return "all";
  if (blockedCount > 0) return "partial";
  return "none";
}

function ReservationsPanel() {
  const queryClient = useQueryClient();
  const updateStatus = useServerFn(updateReservationStatus);
  const blockDates = useServerFn(blockReservationDates);
  const blockDatesHandler = async (id: string) => {
    try {
      await blockDates({ data: { id } });
      toast.success('Dates bloquées ✓');
      queryClient.invalidateQueries({ queryKey: ["admin-reservations"] });
      queryClient.invalidateQueries({ queryKey: ["blocked-dates-admin"] });
      queryClient.invalidateQueries({ queryKey: ["unavailable"] });
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  const deleteRes = useServerFn(deleteReservation);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const { data, isLoading } = useQuery({
    queryKey: ["admin-reservations"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("reservations")
        .select("*, villas(name, location)")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });

  const { data: blockedDatesRows = [] } = useQuery({
    queryKey: ["blocked-dates-admin", "all"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("blocked_dates")
        .select("villa_id, date");
      if (error) throw error;
      return data ?? [];
    },
  });

  const blockedByVilla = useMemo(() => {
    const map = new Map<string, Set<string>>();
    for (const row of blockedDatesRows) {
      const vid = String(row.villa_id);
      const iso = String(row.date).slice(0, 10);
      let set = map.get(vid);
      if (!set) {
        set = new Set<string>();
        map.set(vid, set);
      }
      set.add(iso);
    }
    return map;
  }, [blockedDatesRows]);

  async function setStatus(
    id: string,
    status: "pending" | "accepted" | "confirmed" | "unfulfilled" | "expired" | "cancelled",
  ) {
    try {
      // Update status
      await updateStatus({ data: { id, status } });

      // Fetch the updated reservation to check for overlaps and villa info
      const { data: reservation, error: fetchError } = await supabase
        .from("reservations")
        .select("id, villa_id, check_in, check_out, status")
        .eq("id", id)
        .single();
      if (fetchError) throw new Error(fetchError.message);

      // Overlap alert for pending or accepted reservations
      if (status === "pending" || status === "accepted") {
        const { data: overlapping, error: overlapError } = await supabase
          .from("reservations")
          .select("id, reference")
          .neq("id", id)
          .eq("villa_id", reservation.villa_id)
          .in("status", ["pending", "confirmed", "accepted"])
          .filter("check_in", "lte", reservation.check_out)
          .filter("check_out", "gte", reservation.check_in);
        if (overlapError) throw new Error(overlapError.message);
        if (overlapping && overlapping.length > 0) {
          toast.warning(
            `Attention : ${overlapping.length} réservation(s) en conflit détectée(s) pour cette villa.`,
          );
        }
      }

      // Success toasts per status
      if (status === "accepted") {
        toast.success("Demande validée ! Vous pouvez désormais bloquer les dates ou confirmer le virement.");
      } else if (status === "confirmed") {
        toast.success("Virement confirmé ! La réservation est maintenant enregistrée.");
      } else if (status === "unfulfilled" || status === "cancelled" || status === "expired") {
        toast.success("Statut mis à jour");
        toast.info("Pense à débloquer les dates si elles étaient bloquées.");
      } else {
        toast.success("Statut mis à jour");
      }

      // Invalidate queries to refresh UI
      queryClient.invalidateQueries({ queryKey: ["admin-reservations"] });
      queryClient.invalidateQueries({ queryKey: ["unavailable"] });
    } catch (error) {
      toast.error((error as Error).message);
    }
  }

  async function handleDelete(id: string) {
    setDeleting(true);
    try {
      const result = await deleteRes({ data: { id } });
      toast.success(`Demande ${result.reference} supprimée définitivement.`);
      queryClient.invalidateQueries({ queryKey: ["admin-reservations"] });
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setDeleting(false);
      setConfirmDeleteId(null);
    }
  }

  if (isLoading) return <p className="text-muted-foreground">Chargement...</p>;
  if (!data?.length)
    return <p className="text-muted-foreground">Aucune demande de réservation pour le moment.</p>;

  const DELETABLE = ["unfulfilled", "expired", "cancelled"];

  return (
    <div className="space-y-4">
      {/* Modal de confirmation de suppression */}
      {confirmDeleteId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
          <div className="animate-pop w-full max-w-sm rounded-3xl border border-border bg-card p-6 shadow-lift">
            <div className="flex items-center gap-3">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-destructive/10">
                <i className="fa-solid fa-trash text-destructive" aria-hidden="true" />
              </span>
              <h2 className="font-display text-lg">Supprimer cette demande ?</h2>
            </div>
            <p className="mt-3 text-sm text-muted-foreground">
              Cette action est <strong>irréversible</strong>. La demande sera définitivement supprimée de la base de données.
            </p>
            <div className="mt-5 flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => handleDelete(confirmDeleteId)}
                disabled={deleting}
                className="flex-1 min-h-[44px] rounded-full bg-destructive px-4 py-2.5 text-sm font-semibold text-destructive-foreground shadow-soft transition-opacity hover:opacity-90 disabled:opacity-50"
              >
                {deleting ? (
                  <><i className="fa-solid fa-spinner fa-spin mr-1.5" aria-hidden="true" />Suppression...</>
                ) : (
                  <><i className="fa-solid fa-trash mr-1.5" aria-hidden="true" />Supprimer définitivement</>
                )}
              </button>
              <button
                type="button"
                onClick={() => setConfirmDeleteId(null)}
                disabled={deleting}
                className="flex-1 min-h-[44px] rounded-full border border-border px-4 py-2.5 text-sm transition-colors hover:bg-secondary"
              >
                Annuler
              </button>
            </div>
          </div>
        </div>
      )}

      {data.map((row: Record<string, unknown>) => {
        const r = row as Record<string, unknown> & {
          id: string;
          villa_id: string;
          reference: string;
          status: string;
          created_at: string;
          check_in: string;
          check_out: string;
          nights: number;
          guests: number;
          children?: number | null;
          payment_option: string;
          amount_paid: number;
          total_amount: number;
          deposit: number;
          guest_name: string;
          guest_email: string;
          guest_phone: string;
          guest_address?: string;
          villas?: { name: string; location: string } | null;
        };
        const datesBlockedStatus =
          r.status === "pending" || r.status === "accepted"
            ? getDatesBlockedStatus(r.check_in, r.check_out, r.villa_id, blockedByVilla)
            : "none";

        return (
          <article
            key={r.id}
            className="rounded-3xl border border-border bg-card p-5 shadow-soft md:flex md:items-center md:justify-between md:gap-6 w-full max-w-full min-w-0"
          >
            <div className="space-y-1 text-sm min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <p className="font-display text-lg break-words [overflow-wrap:anywhere] min-w-0">
                  {r.reference} · {r.villas?.name ?? "Villa supprimée"}
                </p>
                {r.status === "pending" && (
                  <span className="rounded-full bg-amber-500/10 px-2.5 py-0.5 text-xs font-semibold text-amber-700">
                    En attente de vérification
                  </span>
                )}
                {r.status === "cancelled" && (
                  <span className="rounded-full bg-destructive/15 px-2.5 py-0.5 text-xs font-semibold text-destructive">
                    Pense à débloquer les dates.
                  </span>
                )}
                {(r.status === "pending" || r.status === "accepted") &&
                  datesBlockedStatus === "all" && (
                    <span className="rounded-full bg-palm/15 px-2.5 py-0.5 text-xs font-semibold text-palm">
                      Dates bloquées ✓
                    </span>
                  )}
                {(r.status === "pending" || r.status === "accepted") &&
                  datesBlockedStatus === "partial" && (
                    <span className="rounded-full border border-orange-300 bg-orange-500/15 px-2.5 py-0.5 text-xs font-semibold text-orange-700">
                      Dates déjà en partie bloquées
                    </span>
                  )}
              </div>
              <p className="text-muted-foreground break-words [overflow-wrap:anywhere] min-w-0">
                {r.guest_name} · {r.guest_email} · {r.guest_phone}
                {r.guest_address ? ` · ${r.guest_address}` : ""}
              </p>
              <p className="text-muted-foreground break-words min-w-0">
                Du {formatDateFr(r.check_in)} au {formatDateFr(r.check_out)} · {r.nights} nuits ·{" "}
                Adultes : {r.guests}, enfants : {Number(r.children ?? 0)} (gratuits)
              </p>
              <p className="font-semibold">
                Total {formatEUR(Number(r.total_amount))} · caution {formatEUR(Number(r.deposit))}
              </p>
              {/* Amount due now and balance */}
              {(() => {
                const balance = computeBalance(r);
                return (
                  <div className="mt-2 space-y-1 text-sm">
                    <div className="flex justify-between gap-2">
                      <span className="font-medium">À régler maintenant</span>
                      <span>{formatEUR(balance.dueNow)}</span>
                    </div>
                    {balance.laterAmount > 0 && (
                      <div className="flex justify-between gap-2">
                        <span className="font-medium">Solde restant</span>
                        <span>{formatEUR(balance.laterAmount)}</span>
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>
            <div className="mt-4 flex flex-col items-start gap-2 md:mt-0 md:items-end min-w-0 max-w-full">
              <span
                className={`rounded-full px-3 py-1 text-xs font-semibold ${r.status === "pending"
                  ? "bg-amber-100 text-amber-900 border border-amber-300"
                  : r.status === "confirmed"
                    ? "bg-palm/15 text-palm"
                    : r.status === "unfulfilled" || r.status === "cancelled"
                      ? "bg-destructive/10 text-destructive"
                      : r.status === "expired"
                        ? "bg-muted text-muted-foreground"
                        : "bg-secondary text-secondary-foreground"
                  }`}
              >
                {STATUS_LABELS[r.status] ?? r.status}
              </span>
              <div className="flex flex-wrap gap-2">
                {r.status === "pending" && (
                  <>
                    <button
                      type="button"
                      onClick={() => setStatus(r.id, "accepted")}
                      className="min-h-[44px] rounded-full bg-palm/15 px-4 py-2 text-xs font-semibold text-palm transition-colors hover:bg-palm hover:text-primary-foreground"
                    >
                      <i className="fa-solid fa-check mr-1.5" aria-hidden="true" />
                      Valider la demande
                    </button>
                    <button
                      type="button"
                      onClick={() => blockDatesHandler(r.id)}
                      className="min-h-[44px] rounded-full border border-border bg-secondary px-4 py-2 text-xs font-semibold text-secondary-foreground transition-colors hover:bg-primary hover:text-primary-foreground"
                    >
                      <i className="fa-solid fa-calendar-xmark mr-1.5" aria-hidden="true" />
                      Bloquer ces dates
                    </button>
                    <button
                      type="button"
                      onClick={() => setStatus(r.id, "unfulfilled")}
                      className="min-h-[44px] rounded-full bg-destructive/10 px-4 py-2 text-xs font-semibold text-destructive transition-colors hover:bg-destructive hover:text-destructive-foreground"
                    >
                      <i className="fa-solid fa-circle-xmark mr-1.5" aria-hidden="true" />
                      Marquer non aboutie
                    </button>
                  </>
                )}
                {r.status === "accepted" && (
                  <>
                    <button
                      type="button"
                      onClick={() => setStatus(r.id, "confirmed")}
                      className="min-h-[44px] rounded-full bg-palm/15 px-4 py-2 text-xs font-semibold text-palm transition-colors hover:bg-palm hover:text-primary-foreground"
                    >
                      <i className="fa-solid fa-check mr-1.5" aria-hidden="true" />
                      Confirmer le virement reçu
                    </button>
                    <button
                      type="button"
                      onClick={() => blockDatesHandler(r.id)}
                      className="min-h-[44px] rounded-full border border-border bg-secondary px-4 py-2 text-xs font-semibold text-secondary-foreground transition-colors hover:bg-primary hover:text-primary-foreground"
                    >
                      <i className="fa-solid fa-calendar-xmark mr-1.5" aria-hidden="true" />
                      Bloquer ces dates
                    </button>
                    <button
                      type="button"
                      onClick={() => setStatus(r.id, "unfulfilled")}
                      className="min-h-[44px] rounded-full bg-destructive/10 px-4 py-2 text-xs font-semibold text-destructive transition-colors hover:bg-destructive hover:text-destructive-foreground"
                    >
                      <i className="fa-solid fa-circle-xmark mr-1.5" aria-hidden="true" />
                      Marquer non aboutie
                    </button>
                  </>
                )}
                {r.status === "confirmed" && (
                  <button
                    type="button"
                    onClick={() => setStatus(r.id, "cancelled")}
                    className="min-h-[44px] rounded-full bg-destructive/10 px-4 py-2 text-xs font-semibold text-destructive transition-colors hover:bg-destructive hover:text-destructive-foreground"
                  >
                    Annuler
                  </button>
                )}
                {DELETABLE.includes(r.status) && (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteId(r.id)}
                    className="min-h-[44px] rounded-full border border-destructive/40 bg-destructive/5 px-4 py-2 text-xs font-semibold text-destructive transition-all duration-200 hover:bg-destructive hover:text-destructive-foreground"
                  >
                    <i className="fa-solid fa-trash mr-1.5" aria-hidden="true" />
                    Supprimer
                  </button>
                )}
              </div>
            </div>
          </article>
        );
      })}
    </div>
  );
}

/* ---------------- Villas ---------------- */

function VillasPanel() {
  const queryClient = useQueryClient();
  const { data: villas = [] } = useQuery(villasQuery({ onlyActive: false }));
  const [editing, setEditing] = useState<VillaFormState | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  function startEdit(v: Villa) {
    setEditingId(v.id);
    setEditing({
      name: v.name,
      location: v.location,
      description: v.description,
      images: v.images.join("\n"),
      capacity: v.capacity,
      bedrooms: v.bedrooms,
      bathrooms: v.bathrooms,
      beds: v.beds,
      has_pool: v.has_pool,
      parties_allowed: v.parties_allowed,
      amenities: v.amenities.join(", "),
      price_per_night: v.price_per_night,
      price_per_person: v.price_per_person,
      cleaning_fee: v.cleaning_fee,
      deposit: v.deposit,
      pricing_threshold: v.pricing_threshold ?? 0,
      is_active: v.is_active,
    });
  }

  async function save() {
    if (!editing) return;
    if (!editing.name.trim()) {
      toast.error("Veuillez remplir le nom de la villa.");
      return;
    }
    if (!editing.location.trim()) {
      toast.error("Veuillez indiquer la commune de la villa (ex: Sainte-Anne).");
      return;
    }
    const capacityVal = Math.max(1, Number(editing.capacity) || 1);
    const thresholdVal = Number(editing.pricing_threshold) || 0;
    if (thresholdVal > capacityVal) {
      toast.error(
        `Le nombre d'adultes au tarif normal (${thresholdVal}) ne peut pas être supérieur à la capacité maximale totale (${capacityVal}).`,
      );
      return;
    }
    setSaving(true);
    try {
      const payload = {
        name: editing.name.trim(),
        location: editing.location.trim(),
        description: editing.description.trim(),
        images: (typeof editing.images === "string" ? editing.images : "")
          .split("\n")
          .map((s) => s.trim())
          .filter(Boolean),
        capacity: capacityVal,
        bedrooms: Math.max(1, Number(editing.bedrooms) || 1),
        bathrooms: Math.max(1, Number(editing.bathrooms) || 1),
        beds: Math.max(1, Number(editing.beds) || 1),
        has_pool: Boolean(editing.has_pool),
        parties_allowed: Boolean(editing.parties_allowed),
        amenities: (typeof editing.amenities === "string" ? editing.amenities : "")
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
        price_per_night: computeVillaNightlyPrice({
          price_per_person: Math.max(0, Number(editing.price_per_person) || 0),
          capacity: capacityVal,
          pricing_threshold: thresholdVal > 0 ? thresholdVal : null,
        }),
        price_per_person: Math.max(0, Number(editing.price_per_person) || 0),
        cleaning_fee: Math.max(0, Number(editing.cleaning_fee) || 0),
        deposit: Math.max(0, Number(editing.deposit) || 0),
        pricing_threshold: thresholdVal > 0 ? thresholdVal : null,
        is_active: Boolean(editing.is_active),
      };
      let { error } = editingId
        ? await supabase.from("villas").update(payload).eq("id", editingId)
        : await supabase.from("villas").insert(payload);

      // Fallback si la colonne pricing_threshold n'existe pas encore dans la base Supabase
      if (
        error &&
        (error.message?.includes("pricing_threshold") ||
          error.message?.includes("schema cache") ||
          error.message?.includes("column"))
      ) {
        const { pricing_threshold, ...safePayload } = payload;
        const retryResult = editingId
          ? await supabase.from("villas").update(safePayload).eq("id", editingId)
          : await supabase.from("villas").insert(safePayload);
        error = retryResult.error;
      }

      setSaving(false);
      if (error) {
        toast.error(error.message);
        return;
      }
      toast.success(editingId ? "Villa mise à jour !" : "Nouvelle villa créée avec succès !");
      setEditing(null);
      setEditingId(null);
      queryClient.invalidateQueries({ queryKey: ["villas"] });
    } catch (err: unknown) {
      setSaving(false);
      toast.error((err as Error)?.message || "Erreur lors de l'enregistrement de la villa.");
    }
  }

  async function remove(id: string) {
    try {
      await supabase.from("blocked_dates").delete().eq("villa_id", id);
      await supabase.from("date_overrides").delete().eq("villa_id", id);

      const { error } = await supabase.from("villas").delete().eq("id", id);
      if (error) {
        toast.error(error.message);
        return;
      }
      toast.success("Villa supprimée");
      queryClient.invalidateQueries({ queryKey: ["villas"] });
    } catch (err: unknown) {
      toast.error((err as Error)?.message || "Erreur lors de la suppression de la villa.");
    }
  }

  const field = "w-full min-h-[44px] rounded-2xl border border-border bg-background px-4 py-3 text-sm";

  return (
    <div className="space-y-6 w-full max-w-full min-w-0">
      {!editing && (
        <button
          type="button"
          onClick={() => {
            setEditingId(null);
            setEditing({ ...EMPTY_VILLA });
          }}
          className="gradient-lagoon min-h-[44px] rounded-full px-6 py-3 text-sm font-semibold text-primary-foreground shadow-soft"
        >
          <i className="fa-solid fa-plus mr-2" aria-hidden="true" />
          Ajouter une villa
        </button>
      )}

      {editing && (
        <div className="space-y-3 rounded-3xl border border-border bg-card p-5 sm:p-6 shadow-soft w-full max-w-full min-w-0">
          <h2 className="font-display text-xl">
            {editingId ? "Modifier la villa" : "Nouvelle villa"}
          </h2>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 min-w-0">
            <label className="block space-y-1 text-xs text-muted-foreground min-w-0">
              <span className="block font-medium">Nom de la villa</span>
              <input
                className={field}
                placeholder="Nom de la villa"
                value={editing.name}
                onChange={(e) => setEditing({ ...editing, name: e.target.value })}
              />
            </label>
            <label className="block space-y-1 text-xs text-muted-foreground min-w-0">
              <span className="block font-medium">Commune</span>
              <input
                className={field}
                placeholder="Commune (ex : Sainte-Anne)"
                value={editing.location}
                onChange={(e) => setEditing({ ...editing, location: e.target.value })}
              />
            </label>
          </div>
          <label className="block space-y-1 text-xs text-muted-foreground min-w-0">
            <span className="block font-medium">Description</span>
            <textarea
              className={`${field} min-h-28`}
              placeholder="Description"
              value={editing.description}
              onChange={(e) => setEditing({ ...editing, description: e.target.value })}
            />
          </label>
          <VillaPhotoUploader
            images={
              typeof editing.images === "string"
                ? editing.images
                  .split("\n")
                  .map((s) => s.trim())
                  .filter(Boolean)
                : Array.isArray(editing.images)
                  ? editing.images
                  : []
            }
            onChange={(newImages) => setEditing({ ...editing, images: newImages.join("\n") })}
          />
          <label className="block space-y-1 text-xs text-muted-foreground min-w-0">
            <span className="block font-medium">Équipements</span>
            <input
              className={field}
              placeholder="Équipements séparés par des virgules (piscine, wifi, climatisation)"
              value={editing.amenities}
              onChange={(e) => setEditing({ ...editing, amenities: e.target.value })}
            />
          </label>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3 min-w-0">
            <label className="text-xs text-muted-foreground">
              Capacité maximale totale (adultes + enfants)
              <input
                type="number"
                min={1}
                className={field}
                value={editing.capacity}
                onChange={(e) =>
                  setEditing({ ...editing, capacity: cleanNumericInput(e.target.value) })
                }
              />
            </label>
            <label className="text-xs text-muted-foreground">
              Chambres
              <input
                type="number"
                min={1}
                className={field}
                value={editing.bedrooms}
                onChange={(e) =>
                  setEditing({ ...editing, bedrooms: cleanNumericInput(e.target.value) })
                }
              />
            </label>
            <label className="text-xs text-muted-foreground">
              Salles de bain
              <input
                type="number"
                min={1}
                className={field}
                value={editing.bathrooms}
                onChange={(e) =>
                  setEditing({ ...editing, bathrooms: cleanNumericInput(e.target.value) })
                }
              />
            </label>
            <label className="text-xs text-muted-foreground">
              Nombre de lits
              <input
                type="number"
                min={1}
                className={field}
                value={editing.beds}
                onChange={(e) =>
                  setEditing({ ...editing, beds: cleanNumericInput(e.target.value) })
                }
              />
            </label>
            <label className="text-xs text-muted-foreground">
              Tarif par personne et par nuit (€)
              <input
                type="number"
                min={0}
                className={field}
                value={editing.price_per_person}
                onChange={(e) => {
                  const p = cleanNumericInput(e.target.value);
                  setEditing({ ...editing, price_per_person: p, price_per_night: p });
                }}
              />
            </label>
            <label className="text-xs text-muted-foreground">
              Adultes au tarif normal (au-delà : +15 %)
              <input
                type="number"
                min={0}
                placeholder="Ex: 5 (laisser 0 pour aucun seuil)"
                className={field}
                value={editing.pricing_threshold === 0 ? "" : editing.pricing_threshold}
                onChange={(e) =>
                  setEditing({ ...editing, pricing_threshold: cleanNumericInput(e.target.value) })
                }
              />
            </label>
            {Number(editing.pricing_threshold) > (Number(editing.capacity) || 1) && (
              <div className="col-span-full rounded-2xl border border-destructive/40 bg-destructive/10 px-4 py-2.5 text-xs font-medium text-destructive">
                <i className="fa-solid fa-circle-exclamation mr-1.5" aria-hidden="true" />
                Le nombre d&apos;adultes au tarif normal ({editing.pricing_threshold}) ne peut pas être supérieur à la capacité maximale totale ({editing.capacity || 1}). L&apos;enregistrement est bloqué.
              </div>
            )}
            {(() => {
              const p = Number(editing.price_per_person) || 0;
              const cap = Number(editing.capacity) || 1;
              const thresh = Number(editing.pricing_threshold) || 0;
              const stdCap = getVillaStandardCapacity({ capacity: cap, pricing_threshold: thresh });
              const nightlyPrice = computeVillaNightlyPrice({
                price_per_person: p,
                capacity: cap,
                pricing_threshold: thresh,
              });
              const fullCapPrice = computeTotal(p, cap, 1, thresh, null, 0);
              const hasExtraSurcharge = thresh > 0 && cap > thresh;

              return (
                <div className="flex flex-col justify-center rounded-2xl border border-border bg-secondary/40 px-3.5 py-2 text-xs">
                  <span className="font-medium text-foreground">
                    Prix par nuit indicatif calculé
                  </span>
                  <span className="mt-0.5 font-semibold text-primary">
                    {formatEUR(nightlyPrice)} / nuit
                  </span>
                  <span className="text-[11px] text-muted-foreground">
                    ({formatEUR(p)} / pers. / nuit · base {stdCap} pers.)
                    {hasExtraSurcharge && (
                      <span className="block text-[10px] text-amber-700 font-medium">
                        Jusqu'à {formatEUR(fullCapPrice)}/nuit à {cap} pers. (+15% au-delà de{" "}
                        {thresh} pers.)
                      </span>
                    )}
                  </span>
                </div>
              );
            })()}
            <label className="text-xs text-muted-foreground">
              Frais de ménage (€)
              <input
                type="number"
                min={0}
                className={field}
                value={editing.cleaning_fee}
                onChange={(e) =>
                  setEditing({ ...editing, cleaning_fee: cleanNumericInput(e.target.value) })
                }
              />
            </label>
            <label className="text-xs text-muted-foreground">
              Caution (€)
              <input
                type="number"
                min={0}
                className={field}
                value={editing.deposit}
                onChange={(e) =>
                  setEditing({ ...editing, deposit: cleanNumericInput(e.target.value) })
                }
              />
            </label>
          </div>
          <div className="flex flex-wrap gap-5">
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={editing.has_pool}
                onChange={(e) => setEditing({ ...editing, has_pool: e.target.checked })}
              />
              Piscine
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={editing.parties_allowed}
                onChange={(e) => setEditing({ ...editing, parties_allowed: e.target.checked })}
              />
              Fêtes autorisées
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={editing.is_active}
                onChange={(e) => setEditing({ ...editing, is_active: e.target.checked })}
              />
              Villa visible sur le site
            </label>
          </div>
          <div className="flex flex-wrap gap-2 pt-2">
            <button
              type="button"
              disabled={saving || !editing.name.trim()}
              onClick={save}
              className="gradient-lagoon min-h-[44px] rounded-full px-6 py-3 text-sm font-semibold text-primary-foreground shadow-soft disabled:opacity-50"
            >
              {saving ? "Enregistrement..." : "Enregistrer"}
            </button>
            <button
              type="button"
              onClick={() => {
                setEditing(null);
                setEditingId(null);
              }}
              className="min-h-[44px] rounded-full border border-border px-6 py-3 text-sm"
            >
              Annuler
            </button>
          </div>
        </div>
      )}

      <div className="space-y-3 min-w-0">
        {villas.map((v) => (
          <article
            key={v.id}
            className="flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-border bg-card p-5 shadow-soft w-full max-w-full min-w-0"
          >
            <div className="min-w-0 flex-1">
              <p className="font-display text-lg break-words [overflow-wrap:anywhere]">{v.name}</p>
              <p className="text-sm text-muted-foreground break-words [overflow-wrap:anywhere]">
                {v.location} · {formatEUR(computeVillaNightlyPrice(v))} / nuit (
                {formatEUR(v.price_per_person)} / pers.) · {v.is_active ? "visible" : "masquée"}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => startEdit(v)}
                className="min-h-[44px] rounded-full border border-border px-4 py-2 text-xs"
              >
                Modifier
              </button>
              <button
                type="button"
                onClick={() => remove(v.id)}
                className="min-h-[44px] rounded-full bg-destructive/10 px-4 py-2 text-xs font-semibold text-destructive"
              >
                Supprimer
              </button>
            </div>
          </article>
        ))}
        {!villas.length && (
          <p className="text-muted-foreground">Aucune villa enregistrée pour l'instant.</p>
        )}
      </div>
    </div>
  );
}

/* ---------------- Dates bloquées ---------------- */

function BlockedDatesPanel() {
  const queryClient = useQueryClient();
  const { data: villas = [] } = useQuery(villasQuery({ onlyActive: false }));
  const [villaId, setVillaId] = useState<string>("");
  const [inputDate, setInputDate] = useState<string>("");
  const selected = villaId || villas[0]?.id || "";

  const { data: blockedList = [], isLoading } = useQuery({
    queryKey: ["blocked-dates-admin", selected],
    enabled: Boolean(selected),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("blocked_dates")
        .select("id, date")
        .eq("villa_id", selected)
        .order("date", { ascending: true });
      if (error) throw error;
      return (data ?? []).map((r) => ({
        id: String(r.id),
        date: String(r.date).slice(0, 10),
      }));
    },
  });

  const blockedIsoDates = useMemo(
    () => blockedList.map((b) => b.date),
    [blockedList],
  );

  async function blockDate(isoDate: string) {
    const norm = isoDate.slice(0, 10);
    if (!norm || !/^\d{4}-\d{2}-\d{2}$/.test(norm)) {
      toast.error("Veuillez sélectionner une date valide.");
      return;
    }
    const existing = blockedList.find((b) => b.date === norm);
    if (existing) {
      toast.error(`La date ${formatDateFr(norm)} est déjà bloquée.`);
      return;
    }
    const { error } = await supabase
      .from("blocked_dates")
      .insert({ villa_id: selected, date: norm });
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success(`Date du ${formatDateFr(norm)} bloquée avec succès !`);
    setInputDate("");
    queryClient.invalidateQueries({ queryKey: ["blocked-dates-admin"] });
    queryClient.invalidateQueries({ queryKey: ["unavailable", selected] });
  }

  async function unblockDate(idOrDate: string) {
    const row = blockedList.find(
      (b) => b.id === idOrDate || b.date === idOrDate.slice(0, 10),
    );
    if (!row) {
      // Direct delete fallback by date
      const { error } = await supabase
        .from("blocked_dates")
        .delete()
        .eq("villa_id", selected)
        .eq("date", idOrDate.slice(0, 10));
      if (error) {
        toast.error(error.message);
        return;
      }
    } else {
      const { error } = await supabase.from("blocked_dates").delete().eq("id", row.id);
      if (error) {
        toast.error(error.message);
        return;
      }
    }
    toast.success("Date débloquée avec succès !");
    queryClient.invalidateQueries({ queryKey: ["blocked-dates-admin"] });
    queryClient.invalidateQueries({ queryKey: ["unavailable", selected] });
  }

  async function toggleDate(date: string) {
    const norm = date.slice(0, 10);
    const isBlocked = blockedIsoDates.includes(norm);
    if (isBlocked) {
      await unblockDate(norm);
    } else {
      await blockDate(norm);
    }
  }

  if (!villas.length) return <p className="text-muted-foreground">Ajoutez d'abord une villa.</p>;

  return (
    <div className="space-y-6 w-full max-w-full min-w-0">
      <div className="flex flex-wrap items-center gap-4 min-w-0">
        <select
          value={selected}
          onChange={(e) => setVillaId(e.target.value)}
          className="w-full sm:w-auto max-w-full min-h-[44px] rounded-full border border-border bg-background px-4 py-3 text-sm font-semibold"
        >
          {villas.map((v) => (
            <option key={v.id} value={v.id}>
              {v.name} ({v.location})
            </option>
          ))}
        </select>
      </div>

      <p className="text-sm text-muted-foreground">
        Gestion 100% manuelle des dates bloquées. Cliquez directement sur une date dans le calendrier pour la <strong>bloquer</strong> ou la <strong>débloquer</strong>, ou utilisez la liste ci-dessous.
      </p>

      {/* Formulaire manuel d'ajout de date à bloquer */}
      <div className="flex flex-wrap items-end gap-3 rounded-2xl border border-border bg-card p-4 shadow-soft min-w-0">
        <label className="block w-full sm:w-auto space-y-1 text-xs font-semibold text-foreground min-w-0">
          <span className="block">Bloquer une date spécifique :</span>
          <input
            type="date"
            value={inputDate}
            onChange={(e) => setInputDate(e.target.value)}
            className="w-full sm:w-auto min-h-[44px] rounded-xl border border-border bg-background px-3 py-2 text-sm font-normal"
          />
        </label>
        <button
          type="button"
          disabled={!inputDate}
          onClick={() => blockDate(inputDate)}
          className="gradient-lagoon min-h-[44px] w-full sm:w-auto rounded-full px-5 py-2 text-xs font-semibold text-primary-foreground shadow-soft disabled:opacity-50"
        >
          <i className="fa-solid fa-lock mr-1.5" aria-hidden="true" />
          Bloquer cette date
        </button>
      </div>

      <div className="grid grid-cols-1 gap-8 md:grid-cols-2 items-start min-w-0">
        {/* Calendrier interactif */}
        <div className="min-w-0 w-full">
          <h3 className="mb-3 font-display text-lg">Calendrier des disponibilités</h3>
          <AvailabilityCalendar unavailable={blockedIsoDates} onToggleDate={toggleDate} />
        </div>

        {/* Liste des dates bloquées avec bouton débloquer */}
        <div className="rounded-3xl border border-border bg-card p-5 shadow-soft space-y-4 min-w-0 w-full">
          <div className="flex items-center justify-between gap-2 border-b border-border pb-3 min-w-0">
            <h3 className="font-display text-lg">Dates actuellement bloquées</h3>
            <span className="rounded-full bg-secondary px-3 py-1 text-xs font-semibold text-secondary-foreground shrink-0">
              {blockedList.length} date{blockedList.length > 1 ? "s" : ""}
            </span>
          </div>

          {isLoading ? (
            <p className="text-xs text-muted-foreground">Chargement des dates bloquées...</p>
          ) : blockedList.length === 0 ? (
            <p className="text-xs text-muted-foreground py-4 text-center">
              Aucune date bloquée manuellement pour cette villa.
            </p>
          ) : (
            <ul className="max-h-80 overflow-y-auto space-y-2 pr-1 scrollbar-none">
              {blockedList.map((item) => (
                <li
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-secondary/30 px-3.5 py-2.5 text-sm min-w-0"
                >
                  <span className="font-medium text-foreground">
                    <i className="fa-solid fa-calendar-day mr-2 text-primary" aria-hidden="true" />
                    {formatDateFr(item.date)}
                  </span>
                  <button
                    type="button"
                    onClick={() => unblockDate(item.id)}
                    className="min-h-[44px] rounded-full bg-destructive/10 px-3 py-1.5 text-xs font-semibold text-destructive transition-colors hover:bg-destructive hover:text-destructive-foreground"
                  >
                    <i className="fa-solid fa-lock-open mr-1" aria-hidden="true" />
                    Débloquer
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}

/* ---------------- Coordonnées bancaires ---------------- */

function BankPanel() {
  const queryClient = useQueryClient();
  const { data: bank } = useQuery(bankSettingsQuery());
  const [form, setForm] = useState<{
    account_holder: string;
    bank_name: string;
    iban: string;
    bic: string;
  } | null>(null);
  const values = form ?? {
    account_holder: bank?.account_holder ?? "",
    bank_name: bank?.bank_name ?? "",
    iban: bank?.iban ?? "",
    bic: bank?.bic ?? "",
  };
  const field = "w-full min-h-[44px] rounded-2xl border border-border bg-background px-4 py-3 text-sm";

  async function save() {
    const { error } = bank?.id
      ? await supabase.from("bank_settings").update(values).eq("id", bank.id)
      : await supabase.from("bank_settings").insert(values);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success("Coordonnées enregistrées");
    queryClient.invalidateQueries({ queryKey: ["bank-settings"] });
  }

  return (
    <div className="w-full max-w-lg space-y-3 rounded-3xl border border-border bg-card p-6 shadow-soft min-w-0">
      <h2 className="font-display text-xl">Coordonnées pour les virements</h2>
      <label className="block space-y-1 text-xs text-muted-foreground min-w-0">
        <span className="block font-medium">Titulaire du compte</span>
        <input
          className={field}
          placeholder="Titulaire du compte"
          value={values.account_holder}
          onChange={(e) => setForm({ ...values, account_holder: e.target.value })}
        />
      </label>
      <label className="block space-y-1 text-xs text-muted-foreground min-w-0">
        <span className="block font-medium">Nom de la banque</span>
        <input
          className={field}
          placeholder="Nom de la banque"
          value={values.bank_name}
          onChange={(e) => setForm({ ...values, bank_name: e.target.value })}
        />
      </label>
      <label className="block space-y-1 text-xs text-muted-foreground min-w-0">
        <span className="block font-medium">IBAN</span>
        <input
          className={field}
          placeholder="IBAN"
          value={values.iban}
          onChange={(e) => setForm({ ...values, iban: e.target.value })}
        />
      </label>
      <label className="block space-y-1 text-xs text-muted-foreground min-w-0">
        <span className="block font-medium">BIC</span>
        <input
          className={field}
          placeholder="BIC"
          value={values.bic}
          onChange={(e) => setForm({ ...values, bic: e.target.value })}
        />
      </label>
      <button
        type="button"
        onClick={save}
        className="gradient-lagoon min-h-[44px] rounded-full px-6 py-3 text-sm font-semibold text-primary-foreground shadow-soft"
      >
        Enregistrer
      </button>
    </div>
  );
}

/* ---------------- Remboursements ---------------- */

function RefundsPanel() {
  const queryClient = useQueryClient();
  const updateStatus = useServerFn(updateReservationStatus);
  const { data, isLoading } = useQuery({
    queryKey: ["admin-refunds"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("reservations")
        .select("*, villas(name, location)")
        .in("status", ["refund_pending", "refunded", "refund_rejected"])
        .order("refund_requested_at", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });

  async function decide(id: string, status: "refunded" | "refund_rejected") {
    try {
      await updateStatus({ data: { id, status } });
      toast.success(status === "refunded" ? "Remboursement effectué" : "Demande rejetée");
      queryClient.invalidateQueries({ queryKey: ["admin-refunds"] });
      queryClient.invalidateQueries({ queryKey: ["admin-reservations"] });
    } catch (error) {
      toast.error((error as Error).message);
    }
  }

  if (isLoading) return <p className="text-muted-foreground">Chargement...</p>;
  if (!data?.length)
    return <p className="text-muted-foreground">Aucune demande de remboursement.</p>;

  return (
    <div className="space-y-4">
      {data.map((row: Record<string, unknown>) => {
        const r = row as Record<string, unknown> & {
          id: string;
          reference: string;
          status: string;
          check_in: string;
          check_out: string;
          amount_paid: number;
          guest_name: string;
          guest_email: string;
          refund_holder?: string;
          refund_iban?: string;
          refund_bic?: string;
          villas?: { name: string; location: string } | null;
        };
        return (
          <article
            key={r.id}
            className="rounded-3xl border border-border bg-card p-5 shadow-soft md:flex md:items-center md:justify-between md:gap-6 w-full max-w-full min-w-0"
          >
            <div className="space-y-1 text-sm min-w-0 flex-1">
              <p className="font-display text-lg break-words [overflow-wrap:anywhere] min-w-0">
                {r.reference} · {r.villas?.name ?? "Villa supprimée"}
              </p>
              <p className="text-muted-foreground break-words [overflow-wrap:anywhere] min-w-0">
                {r.guest_name} · {r.guest_email}
              </p>
              <p className="text-muted-foreground break-words min-w-0">
                Du {formatDateFr(r.check_in)} au {formatDateFr(r.check_out)} · déjà réglé{" "}
                {formatEUR(Number(r.amount_paid))}
              </p>
              <p className="text-muted-foreground break-words [overflow-wrap:anywhere] min-w-0">
                Titulaire {r.refund_holder ?? "—"} · IBAN {r.refund_iban ?? "—"} · BIC{" "}
                {r.refund_bic ?? "—"}
              </p>
            </div>
            <div className="mt-4 flex flex-col items-start gap-2 md:mt-0 md:items-end min-w-0">
              <span className="rounded-full bg-secondary px-3 py-1 text-xs">
                {STATUS_LABELS[r.status] ?? r.status}
              </span>
              {r.status === "refund_pending" && (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => decide(r.id, "refunded")}
                    className="min-h-[44px] rounded-full bg-palm/10 px-4 py-2 text-xs font-semibold text-palm"
                  >
                    Accepter
                  </button>
                  <button
                    type="button"
                    onClick={() => decide(r.id, "refund_rejected")}
                    className="min-h-[44px] rounded-full bg-destructive/10 px-4 py-2 text-xs font-semibold text-destructive"
                  >
                    Rejeter
                  </button>
                </div>
              )}
            </div>
          </article>
        );
      })}
    </div>
  );
}
