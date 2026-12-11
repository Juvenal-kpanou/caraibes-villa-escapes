import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { SiteLayout } from "@/components/site/SiteLayout";
import { Reveal } from "@/components/site/Reveal";
import { getReservationByReference, requestRefund, cancelReservationByGuest } from "@/lib/reservations.functions";
import {
  ReservationVoucher,
  downloadReservationVoucher,
} from "@/components/site/ReservationVoucher";
import type { VoucherReservation } from "@/components/site/ReservationVoucher";
import {
  BALANCE_NOTICE,
  CAUTION_NOTICE,
  REFERENCE_PREFIX,
  SITE_NAME,
  WHATSAPP_DISPLAY,
  WHATSAPP_LINK,
  computeBalance,
  computeBreakdown,
  paymentOptionLabel,
  requiresDeposit,
} from "@/lib/site";
import { STATUS_LABELS, formatDateFr, formatEUR } from "@/lib/villas";

export const Route = createFileRoute("/ma-reservation")({
  head: () => ({
    meta: [
      { title: `Suivre ma réservation — ${SITE_NAME}` },
      {
        name: "description",
        content:
          `Saisissez votre référence ${REFERENCE_PREFIX}-XXXXXXXXXX pour consulter le statut de votre séjour, le montant à régler et nos coordonnées bancaires.`,
      },
      { property: "og:title", content: `Suivre ma réservation — ${SITE_NAME}` },
      {
        property: "og:description",
        content: "Consultez votre dossier de réservation avec votre référence.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: MyReservationPage,
});

const STATUS_STYLES: Record<string, string> = {
  pending: "bg-amber-100 text-amber-900 border border-amber-300 font-semibold",
  confirmed: "bg-palm/15 text-palm font-semibold",
  unfulfilled: "bg-destructive/10 text-destructive font-semibold",
  expired: "bg-muted text-muted-foreground font-semibold",
  cancelled: "bg-destructive/10 text-destructive font-semibold",
  refund_pending: "bg-sand/60 text-foreground font-semibold",
  refunded: "bg-palm/15 text-palm font-semibold",
  refund_rejected: "bg-destructive/10 text-destructive font-semibold",
};

function getStatusClientMessage(
  status: string,
  balance: ReturnType<typeof computeBalance>,
): string {
  if (status === "pending") {
    return "Demande reçue, en attente de validation.";
  }
  if (status === "accepted") {
    return "Demande validée : il reste à effectuer votre paiement.";
  }
  if (status === "confirmed") {
    if (balance.laterAmount > 0) {
      if (balance.immediate) {
        return "Acompte reçu : solde à régler immédiatement (arrivée proche)";
      }
      if (balance.dueDate) {
        return `Acompte reçu : solde à régler avant le ${formatDateFr(balance.dueDate)}`;
      }
      return "Acompte reçu : solde à régler plus tard.";
    }
    return "Réservation soldée.";
  }
  if (status === "unfulfilled") {
    return "Demande non aboutie.";
  }
  if (status === "cancelled") {
    return "Réservation annulée.";
  }
  if (status === "refund_pending") {
    return "Demande de remboursement en cours.";
  }
  if (status === "refunded") {
    return "Remboursement effectué.";
  }
  if (status === "refund_rejected") {
    return "Demande de remboursement rejetée.";
  }
  if (status === "expired") {
    return "Demande expirée.";
  }
  return STATUS_LABELS[status] ?? status;
}

/** Détail du montant dans la page de suivi : lit les valeurs enregistrées, repli par recalcul. */
function TrackingBreakdown({ reservation }: {
  reservation: {
    guests: number;
    children?: number | null;
    nights: number;
    price_per_person: number;
    price_per_night: number;
    cleaning_fee: number;
    deposit: number;
    total_amount: number;
    amount_due_now: number;
    amount_paid: number;
    payment_option: string;
    check_in: string;
    created_at: string;
    standard_amount?: number | null;
    surcharge_amount?: number | null;
    pricing_threshold_used?: number | null;
    villas?: { capacity?: number | null; pricing_threshold?: number | null } | null;
  };
}) {
  const r = reservation;
  const cleaningFee = Number(r.cleaning_fee ?? 0);

  // Lire les valeurs enregistrées, ou recalculer en repli (anciennes réservations)
  let standardAmount: number;
  let surchargeAmount: number;
  let hasSurcharge: boolean;
  if (r.standard_amount != null && r.surcharge_amount != null) {
    standardAmount = Number(r.standard_amount);
    surchargeAmount = Number(r.surcharge_amount);
    hasSurcharge = surchargeAmount > 0;
  } else {
    const threshold = r.pricing_threshold_used ?? r.villas?.pricing_threshold;
    const capacity = r.villas?.capacity;
    const bd = computeBreakdown(Number(r.price_per_person), r.guests, r.nights, threshold, capacity, cleaningFee);
    standardAmount = bd.standardAmount;
    surchargeAmount = bd.surchargeAmount;
    hasSurcharge = bd.hasSurcharge;
  }

  const balance = computeBalance(r);
  const hasDeposit = requiresDeposit(r.payment_option);
  const caution = Number(r.deposit);

  return (
    <div className="rounded-2xl bg-secondary/50 p-4 sm:p-5 min-w-0 space-y-3">
      <h3 className="font-semibold">Détail du montant</h3>
      <dl className="space-y-2 text-sm">
        {hasSurcharge ? (
          <>
            <div className="flex justify-between gap-2 flex-wrap text-muted-foreground">
              <dt>Séjour (tarif normal)</dt>
              <dd>{formatEUR(standardAmount)}</dd>
            </div>
            <div className="flex justify-between gap-2 flex-wrap text-amber-800 font-medium">
              <dt>Majoration +15 %</dt>
              <dd>{formatEUR(surchargeAmount)}</dd>
            </div>
          </>
        ) : (
          <div className="flex justify-between gap-2 flex-wrap text-muted-foreground">
            <dt>Séjour</dt>
            <dd>{formatEUR(standardAmount)}</dd>
          </div>
        )}
        {Number(r.children ?? 0) > 0 && (
          <div className="flex justify-between gap-2 flex-wrap text-muted-foreground">
            <dt>Enfants (gratuits) : {Number(r.children ?? 0)}</dt>
            <dd>{formatEUR(0)}</dd>
          </div>
        )}
        <div className="flex justify-between gap-2 flex-wrap text-muted-foreground">
          <dt>Frais de ménage</dt>
          <dd>{formatEUR(cleaningFee)}</dd>
        </div>
        <div className="flex justify-between gap-2 flex-wrap border-t border-border pt-2 font-display text-lg">
          <dt>Total du séjour</dt>
          <dd>{formatEUR(r.total_amount)}</dd>
        </div>
      </dl>

      {/* Caution */}
      <p className="text-xs text-muted-foreground">
        <span className="font-semibold">Caution {formatEUR(caution)}</span>
        {hasDeposit
          ? ` — incluse dans le montant à régler maintenant. ${CAUTION_NOTICE}`
          : ` — à régler sur place à l'arrivée. ${CAUTION_NOTICE}`}
      </p>

      {/* À régler maintenant */}
      <div className="rounded-xl border border-primary/40 bg-primary/5 px-3 py-2.5 space-y-1">
        <p className="font-semibold text-sm">
          <i className="fa-solid fa-euro-sign mr-1.5 text-primary" aria-hidden="true" />
          À régler maintenant : {formatEUR(balance.dueNow)}
        </p>
        <p className="text-xs text-muted-foreground">
          {paymentOptionLabel(r.payment_option)}
        </p>
      </div>

      {/* Solde */}
      {balance.laterAmount > 0 ? (
        <div className="rounded-xl border border-amber-400/40 bg-amber-50/60 dark:bg-amber-900/10 px-3 py-2 space-y-1 text-xs">
          <p className="font-semibold text-foreground">
            Solde restant à régler : {formatEUR(balance.laterAmount)}
          </p>
          {balance.immediate ? (
            <p className="text-amber-800 font-medium">
              <i className="fa-solid fa-triangle-exclamation mr-1" aria-hidden="true" />
              À régler immédiatement (arrivée proche).
            </p>
          ) : balance.dueDate ? (
            <p className="text-muted-foreground">
              Au plus tard le <strong>{formatDateFr(balance.dueDate)}</strong> (48 h avant l&apos;arrivée).
            </p>
          ) : null}
          <p className="text-muted-foreground italic">{BALANCE_NOTICE}</p>
        </div>
      ) : (
        <div className="rounded-xl bg-palm/10 px-3 py-2 text-center text-xs font-semibold text-palm">
          Solde payé intégralement ✓
        </div>
      )}
    </div>
  );
}

function MyReservationPage() {
  const [reference, setReference] = useState("");
  const [email, setEmail] = useState("");
  const lookup = useServerFn(getReservationByReference);
  const refund = useServerFn(requestRefund);
  const cancel = useServerFn(cancelReservationByGuest);
  const [showCancel, setShowCancel] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [bankForm, setBankForm] = useState({ holder: "", iban: "", bic: "" });

  const mutation = useMutation({
    mutationFn: (payload: { reference: string; email: string }) => lookup({ data: payload }),
    onSuccess: () => {
      setShowCancel(false);
      setConfirmCancel(false);
    },
  });

  const cancelMutation = useMutation({
    mutationFn: (payload: { reference: string; email: string }) => cancel({ data: payload }),
    onSuccess: () => {
      setConfirmCancel(false);
      mutation.mutate({ reference: reference.trim().toUpperCase(), email: email.trim() });
    },
  });

  const refundMutation = useMutation({
    mutationFn: (payload: {
      reference: string;
      email: string;
      holder: string;
      iban: string;
      bic: string;
    }) => refund({ data: payload }),
    onSuccess: () =>
      mutation.mutate({ reference: reference.trim().toUpperCase(), email: email.trim() }),
  });

  const result = mutation.data;
  const reservation = result?.reservation as
    | {
      reference: string;
      guest_name: string;
      guest_email?: string;
      guest_phone?: string;
      guest_address?: string | null;
      guests: number;
      children?: number | null;
      check_in: string;
      check_out: string;
      nights: number;
      price_per_night: number;
      price_per_person: number;
      cleaning_fee: number;
      deposit: number;
      total_amount: number;
      amount_due_now: number;
      amount_paid: number;
      payment_option: string;
      standard_amount?: number | null;
      surcharge_amount?: number | null;
      pricing_threshold_used?: number | null;
      status: string;
      created_at: string;
      villas: { name: string; location: string; capacity?: number | null; pricing_threshold?: number | null; images: string[] } | null;
    }
    | null
    | undefined;

  return (
    <SiteLayout>
      <section className="bg-gradient-to-b from-secondary/40 to-background w-full max-w-full">
        <div className="mx-auto w-full max-w-3xl px-4 py-14 text-center md:py-20 min-w-0">
          <Reveal>
            <p className="text-xs uppercase tracking-[0.24em] text-primary">
              Suivi de dossier (Sans compte)
            </p>
            <h1 className="mt-2 font-display text-4xl md:text-5xl">Suivre ma réservation</h1>
            <p className="mx-auto mt-4 max-w-xl text-muted-foreground">
              Saisissez la référence reçue lors de votre demande (format {REFERENCE_PREFIX}-XXXXXXXXXX) et l'adresse
              e-mail renseignée lors de votre réservation pour retrouver votre dossier.
            </p>
          </Reveal>
        </div>
      </section>

      <section className="mx-auto w-full max-w-3xl px-4 pb-20 min-w-0">
        <Reveal className="min-w-0 w-full max-w-full">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const ref = reference.trim().toUpperCase();
              const mail = email.trim();
              if (ref.length >= 4 && mail.includes("@"))
                mutation.mutate({ reference: ref, email: mail });
            }}
            className="flex flex-col gap-4 rounded-3xl border border-border bg-card p-5 sm:p-6 shadow-soft w-full max-w-full min-w-0"
          >
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 min-w-0">
              <label className="block w-full space-y-1.5 text-sm min-w-0">
                <span className="block font-medium text-foreground">
                  Référence de réservation
                </span>
                <input
                  type="text"
                  value={reference}
                  onChange={(e) => setReference(e.target.value.toUpperCase())}
                  placeholder={`${REFERENCE_PREFIX}-XXXXXXXXXX`}
                  required
                  className="w-full min-h-[44px] rounded-2xl border border-border bg-background px-4 py-3 tracking-[0.08em] outline-none transition focus:border-primary"
                />
              </label>
              <label className="block w-full space-y-1.5 text-sm min-w-0">
                <span className="block font-medium text-foreground">
                  E-mail du dossier
                </span>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="votre@email.com"
                  required
                  className="w-full min-h-[44px] rounded-2xl border border-border bg-background px-4 py-3 outline-none transition focus:border-primary"
                />
              </label>
            </div>
            <button
              type="submit"
              disabled={
                mutation.isPending || reference.trim().length < 4 || !email.trim().includes("@")
              }
              className="w-full sm:w-auto self-start min-h-[44px] rounded-full bg-primary px-6 py-3 font-semibold text-primary-foreground shadow-soft transition-all duration-300 hover:brightness-110 disabled:opacity-60 cursor-pointer"
            >
              {mutation.isPending ? (
                <>
                  <i className="fa-solid fa-spinner fa-spin mr-2" aria-hidden="true" />
                  Recherche…
                </>
              ) : (
                <>
                  <i className="fa-solid fa-magnifying-glass mr-2" aria-hidden="true" />
                  Rechercher
                </>
              )}
            </button>
          </form>
        </Reveal>

        {mutation.isError && (
          <p className="mt-5 rounded-2xl bg-destructive/10 p-4 text-sm text-destructive">
            Une erreur est survenue lors de la recherche. Merci de réessayer.
          </p>
        )}

        {mutation.isSuccess && !reservation && (
          <div className="mt-6 rounded-3xl border border-dashed border-border p-10 text-center">
            <i className="fa-solid fa-circle-question text-3xl text-primary" aria-hidden="true" />
            <p className="mt-4 text-muted-foreground">
              Aucun dossier ne correspond à cette référence. Vérifiez la saisie ou contactez-nous.
            </p>
          </div>
        )}

        {reservation && (() => {
          const balance = computeBalance(reservation);
          const statusMessage = getStatusClientMessage(reservation.status, balance);
          const showBankDetails =
            Boolean(result?.bank) &&
            !["unfulfilled", "expired", "cancelled", "refund_pending", "refunded", "refund_rejected"].includes(
              reservation.status,
            );
          const whatsappMessage = `Bonjour, je vous envoie le justificatif / le reçu de paiement de ma réservation ${reservation.reference}.`;
          const whatsappHref = `${WHATSAPP_LINK}?text=${encodeURIComponent(whatsappMessage)}`;

          return (
            <div className="mt-8 space-y-6 animate-pop w-full max-w-full min-w-0">
              {/* Bloc statut */}
              <div
                className={`rounded-3xl border p-5 sm:p-6 shadow-soft w-full max-w-full min-w-0 ${reservation.status === "confirmed"
                  ? "border-palm/30 bg-palm/10 text-foreground"
                  : reservation.status === "pending"
                    ? "border-amber-300 bg-amber-500/10 text-foreground"
                    : reservation.status === "accepted"
                      ? "border-primary/30 bg-primary/10 text-foreground"
                      : ["unfulfilled", "cancelled", "refund_rejected"].includes(reservation.status)
                        ? "border-destructive/30 bg-destructive/10 text-foreground"
                        : "border-border bg-card text-foreground"
                  }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-3 min-w-0">
                  <div className="flex flex-wrap items-center gap-3 min-w-0">
                    <span
                      className={`inline-flex items-center rounded-full px-4 py-1.5 text-sm font-semibold ${STATUS_STYLES[reservation.status] ?? "bg-secondary text-secondary-foreground"
                        }`}
                    >
                      {STATUS_LABELS[reservation.status] ?? reservation.status}
                    </span>
                    <span className="text-xs uppercase tracking-[0.16em] text-muted-foreground font-medium break-words [overflow-wrap:anywhere] min-w-0">
                      {reservation.reference}
                    </span>
                  </div>
                </div>
                <div className="mt-3 flex items-start gap-3 min-w-0">
                  <i
                    className={`mt-0.5 shrink-0 text-lg ${reservation.status === "confirmed"
                      ? "fa-solid fa-circle-check text-palm"
                      : reservation.status === "pending"
                        ? "fa-solid fa-clock text-amber-600"
                        : reservation.status === "accepted"
                          ? "fa-solid fa-envelope-open-text text-primary"
                          : ["unfulfilled", "cancelled", "refund_rejected"].includes(reservation.status)
                            ? "fa-solid fa-circle-xmark text-destructive"
                            : "fa-solid fa-circle-info text-primary"
                      }`}
                    aria-hidden="true"
                  />
                  <div className="space-y-1 min-w-0 flex-1 break-words [overflow-wrap:anywhere]">
                    <p className="font-semibold text-base sm:text-lg">{statusMessage}</p>
                    {reservation.status === "pending" && (
                      <p className="text-sm text-muted-foreground">
                        Votre demande de réservation a bien été prise en compte. Pour valider définitivement
                        votre séjour, merci d&apos;effectuer le virement bancaire ci-dessous en indiquant la référence{" "}
                        <strong>{reservation.reference}</strong>.
                      </p>
                    )}
                    {reservation.status === "accepted" && (
                      <p className="text-sm text-muted-foreground">
                        Votre demande a été validée par notre équipe. Merci d&apos;effectuer votre virement avec la référence{" "}
                        <strong>{reservation.reference}</strong> pour confirmer votre séjour.
                      </p>
                    )}
                    {reservation.status === "unfulfilled" && (
                      <p className="text-sm text-muted-foreground">
                        Votre demande de réservation n&apos;a pas pu être finalisée. Si vous souhaitez effectuer un nouveau
                        séjour, n&apos;hésitez pas à faire une nouvelle demande.
                      </p>
                    )}
                    {reservation.status === "expired" && (
                      <p className="text-sm text-muted-foreground">
                        Cette demande a expiré. Si vous souhaitez toujours séjourner chez nous, vous pouvez effectuer une nouvelle demande de réservation.
                      </p>
                    )}
                    {reservation.status === "refund_pending" && (
                      <p className="text-sm text-muted-foreground">
                        Votre demande de remboursement est en cours de traitement. Le remboursement interviendra sous 24 h.
                      </p>
                    )}
                    {reservation.status === "refunded" && (
                      <p className="text-sm text-muted-foreground">
                        Le remboursement a été effectué sur votre compte bancaire.
                      </p>
                    )}
                    {reservation.status === "refund_rejected" && (
                      <p className="text-sm text-muted-foreground">
                        Votre demande de remboursement a été rejetée. Contactez-nous pour en savoir plus.
                      </p>
                    )}
                  </div>
                </div>
              </div>

              {/* Dossier de réservation */}
              <div className="rounded-3xl border border-border bg-card shadow-soft w-full max-w-full min-w-0">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border p-4 sm:p-6 min-w-0">
                  <div className="min-w-0">
                    <p className="text-xs uppercase tracking-[0.16em] text-muted-foreground">
                      Référence
                    </p>
                    <p className="font-display text-2xl break-words [overflow-wrap:anywhere]">{reservation.reference}</p>
                  </div>
                  <span
                    className={`rounded-full px-4 py-1.5 text-sm font-semibold ${STATUS_STYLES[reservation.status] ?? "bg-secondary text-secondary-foreground"
                      }`}
                  >
                    {STATUS_LABELS[reservation.status] ?? reservation.status}
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-5 p-4 sm:p-6 md:grid-cols-2 md:gap-6 min-w-0">
                  <div className="min-w-0">
                    <h2 className="font-display text-xl break-words [overflow-wrap:anywhere]">{reservation.villas?.name ?? "Villa"}</h2>
                    {reservation.villas?.location && (
                      <p className="mt-1 text-sm text-muted-foreground break-words [overflow-wrap:anywhere]">
                        <i
                          className="fa-solid fa-location-dot mr-1.5 text-primary"
                          aria-hidden="true"
                        />
                        {reservation.villas.location}
                      </p>
                    )}
                    <dl className="mt-4 space-y-2 text-sm min-w-0">
                      <div className="flex flex-wrap justify-between gap-x-4 gap-y-1 min-w-0">
                        <dt className="text-muted-foreground shrink-0">Arrivée</dt>
                        <dd className="font-semibold text-right break-words [overflow-wrap:anywhere] min-w-0">{formatDateFr(reservation.check_in)}</dd>
                      </div>
                      <div className="flex flex-wrap justify-between gap-x-4 gap-y-1 min-w-0">
                        <dt className="text-muted-foreground shrink-0">Départ</dt>
                        <dd className="font-semibold text-right break-words [overflow-wrap:anywhere] min-w-0">{formatDateFr(reservation.check_out)}</dd>
                      </div>
                      <div className="flex flex-wrap justify-between gap-x-4 gap-y-1 min-w-0">
                        <dt className="text-muted-foreground shrink-0">Voyageurs</dt>
                        <dd className="font-semibold text-right break-words [overflow-wrap:anywhere] min-w-0">
                          Adultes : {reservation.guests}, enfants : {Number(reservation.children ?? 0)} (gratuits)
                        </dd>
                      </div>
                      <div className="flex flex-wrap justify-between gap-x-4 gap-y-1 min-w-0">
                        <dt className="text-muted-foreground shrink-0">Titulaire</dt>
                        <dd className="font-semibold text-right break-words [overflow-wrap:anywhere] min-w-0 max-w-full">{reservation.guest_name}</dd>
                      </div>
                      {Boolean(reservation.guest_email) && (
                        <div className="flex flex-wrap justify-between gap-x-4 gap-y-1 min-w-0">
                          <dt className="text-muted-foreground shrink-0">E-mail</dt>
                          <dd className="font-semibold text-right break-words [overflow-wrap:anywhere] min-w-0 max-w-full">{reservation.guest_email}</dd>
                        </div>
                      )}
                      {Boolean(reservation.guest_address) && (
                        <div className="flex flex-wrap justify-between gap-x-4 gap-y-1 min-w-0">
                          <dt className="text-muted-foreground shrink-0">Adresse</dt>
                          <dd className="font-semibold text-right break-words [overflow-wrap:anywhere] min-w-0 max-w-full">
                            {reservation.guest_address}
                          </dd>
                        </div>
                      )}
                    </dl>
                  </div>

                  <TrackingBreakdown reservation={reservation} />
                </div>
              </div>

              {/* Bloc coordonnées bancaires */}
              {showBankDetails && result?.bank && (
                <div className="rounded-3xl border border-border bg-card p-6 shadow-soft w-full max-w-full min-w-0">
                  <h3 className="font-display text-xl">
                    <i
                      className="fa-solid fa-building-columns mr-2 text-primary"
                      aria-hidden="true"
                    />
                    Coordonnées bancaires pour le virement
                  </h3>
                  <p className="mt-2 text-sm text-muted-foreground break-words [overflow-wrap:anywhere]">
                    Indiquez obligatoirement la référence <strong>{reservation.reference}</strong> dans le libellé de votre virement.
                  </p>
                  <dl className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 min-w-0">
                    {[
                      ["Titulaire", result.bank.account_holder],
                      ["Banque", result.bank.bank_name],
                      ["IBAN", result.bank.iban],
                      ["BIC", result.bank.bic],
                    ].map(([label, value]) => (
                      <div key={label} className="rounded-2xl bg-secondary/50 p-4 min-w-0">
                        <dt className="text-xs uppercase tracking-[0.16em] text-muted-foreground">
                          {label}
                        </dt>
                        <dd className="mt-1 font-semibold break-words [overflow-wrap:anywhere]">{value}</dd>
                      </div>
                    ))}
                  </dl>
                </div>
              )}

              {/* Documents & Justificatifs */}
              <div className="rounded-3xl border border-border bg-card p-6 shadow-soft space-y-4 w-full max-w-full min-w-0">
                <h3 className="font-display text-xl">
                  <i className="fa-solid fa-file-lines mr-2 text-primary" aria-hidden="true" />
                  Documents et justificatifs
                </h3>
                <div className="flex flex-wrap gap-3">
                  <button
                    type="button"
                    onClick={() =>
                      downloadReservationVoucher(
                        reservation as unknown as VoucherReservation,
                        "demande",
                        result?.bank,
                      )
                    }
                    className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full bg-secondary px-5 py-2.5 text-sm font-semibold text-secondary-foreground transition-all duration-300 hover:bg-primary hover:text-primary-foreground cursor-pointer"
                  >
                    <i className="fa-solid fa-download" aria-hidden="true" />
                    Télécharger mon justificatif
                  </button>
                  {reservation.status === "confirmed" && (
                    <button
                      type="button"
                      onClick={() =>
                        downloadReservationVoucher(
                          reservation as unknown as VoucherReservation,
                          "confirmation",
                          result?.bank,
                        )
                      }
                      className="gradient-lagoon inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full px-5 py-2.5 text-sm font-semibold text-primary-foreground shadow-soft transition-all duration-300 hover:brightness-110 cursor-pointer"
                    >
                      <i className="fa-solid fa-file-circle-check" aria-hidden="true" />
                      Télécharger la confirmation de réservation
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full border border-border bg-background px-5 py-2.5 text-sm font-semibold text-foreground transition-all duration-300 hover:bg-secondary cursor-pointer"
                  >
                    <i className="fa-solid fa-print" aria-hidden="true" />
                    Imprimer le justificatif
                  </button>
                </div>

                {/* Bouton WhatsApp */}
                <div className="rounded-2xl border border-emerald-500/35 bg-emerald-500/10 p-4 space-y-2 min-w-0">
                  <a
                    href={whatsappHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-[44px] w-full sm:w-auto items-center justify-center gap-2 rounded-full bg-[#25D366] px-5 py-2.5 text-sm font-semibold text-white shadow-soft transition-all hover:brightness-105"
                  >
                    <i className="fa-brands fa-whatsapp text-lg" aria-hidden="true" />
                    Envoyer ma capture sur WhatsApp
                  </a>
                  <p className="text-xs text-muted-foreground">
                    Pensez à joindre votre capture d&apos;écran ou votre fichier dans la conversation WhatsApp avec le gestionnaire au {WHATSAPP_DISPLAY}.
                  </p>
                </div>
              </div>

              {/* Justificatif visuel */}
              <ReservationVoucher
                reservation={reservation as unknown as VoucherReservation}
                kind={reservation.status === "confirmed" ? "confirmation" : "demande"}
              />

              {/* Annulation pour statuts pending et accepted */}
              {["pending", "accepted"].includes(reservation.status) && (
                <div className="rounded-3xl border border-border bg-card p-6 shadow-soft w-full max-w-full min-w-0">
                  <h3 className="font-display text-xl">
                    <i className="fa-solid fa-rotate-left mr-2 text-primary" aria-hidden="true" />
                    Annuler ma réservation
                  </h3>
                  <p className="mt-2 text-sm text-muted-foreground">
                    L&apos;annulation est gratuite et sans frais.
                  </p>

                  {!confirmCancel ? (
                    <button
                      type="button"
                      onClick={() => setConfirmCancel(true)}
                      className="mt-4 min-h-[44px] rounded-full bg-secondary px-5 py-2.5 text-sm font-semibold text-secondary-foreground transition-all duration-300 hover:bg-destructive hover:text-destructive-foreground cursor-pointer"
                    >
                      Annuler ma réservation
                    </button>
                  ) : (
                    <div className="mt-4 rounded-2xl border border-destructive/30 bg-destructive/10 p-4 space-y-3 min-w-0">
                      <p className="text-sm font-semibold text-destructive">
                        Confirmez-vous l&apos;annulation ? Elle est gratuite et définitive.
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={cancelMutation.isPending}
                          onClick={() =>
                            cancelMutation.mutate({
                              reference: reservation.reference,
                              email: email.trim(),
                            })
                          }
                          className="min-h-[44px] rounded-full bg-destructive px-5 py-2.5 text-sm font-semibold text-destructive-foreground shadow-soft transition-opacity hover:opacity-90 disabled:opacity-50 cursor-pointer"
                        >
                          {cancelMutation.isPending ? "Annulation en cours..." : "Oui, annuler"}
                        </button>
                        <button
                          type="button"
                          disabled={cancelMutation.isPending}
                          onClick={() => setConfirmCancel(false)}
                          className="min-h-[44px] rounded-full border border-border bg-background px-5 py-2.5 text-sm font-semibold text-foreground transition-colors hover:bg-secondary cursor-pointer"
                        >
                          Non, garder ma réservation
                        </button>
                      </div>
                      {cancelMutation.isError && (
                        <p className="text-xs text-destructive">
                          {(cancelMutation.error as Error).message}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Message et WhatsApp pour réservation annulée */}
              {reservation.status === "cancelled" && (
                <div className="rounded-3xl border border-destructive/20 bg-destructive/5 p-6 shadow-soft space-y-3 w-full max-w-full min-w-0">
                  <div className="flex items-start gap-3 min-w-0">
                    <i className="fa-solid fa-circle-xmark mt-1 shrink-0 text-destructive text-lg" aria-hidden="true" />
                    <div className="space-y-1 min-w-0 flex-1 break-words [overflow-wrap:anywhere]">
                      <p className="font-semibold text-base text-foreground">
                        Votre réservation est annulée. Si vous aviez déjà effectué un virement, contactez-nous sur WhatsApp pour le remboursement.
                      </p>
                    </div>
                  </div>
                  <div className="pt-2">
                    <a
                      href={`${WHATSAPP_LINK}?text=${encodeURIComponent(
                        `Bonjour, j'ai annulé ma réservation ${reservation.reference} et je souhaite un remboursement.`,
                      )}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-[44px] w-full sm:w-auto items-center justify-center gap-2 rounded-full bg-[#25D366] px-5 py-2.5 text-sm font-semibold text-white shadow-soft transition-all hover:brightness-105"
                    >
                      <i className="fa-brands fa-whatsapp text-lg" aria-hidden="true" />
                      Contacter sur WhatsApp pour le remboursement
                    </a>
                  </div>
                </div>
              )}

              {/* Statut confirmed : conserve le formulaire de remboursement existant (requestRefund) */}
              {reservation.status === "confirmed" && (
                <div className="rounded-3xl border border-border bg-card p-6 shadow-soft w-full max-w-full min-w-0">
                  <h3 className="font-display text-xl">
                    <i className="fa-solid fa-rotate-left mr-2 text-primary" aria-hidden="true" />
                    Demande d&apos;annulation et de remboursement
                  </h3>
                  <p className="mt-2 text-sm text-muted-foreground">
                    L&apos;annulation est gratuite. Indiquez vos coordonnées bancaires pour recevoir le
                    remboursement.
                  </p>
                  <div className="mt-3 rounded-2xl bg-secondary/50 p-4 text-sm">
                    <span className="text-muted-foreground">Montant à rembourser : </span>
                    <strong className="font-display text-base text-foreground">
                      {formatEUR(Number(reservation.amount_paid))}
                    </strong>
                  </div>

                  {refundMutation.isSuccess ? (
                    <div className="mt-4 rounded-2xl border border-palm/30 bg-palm/10 p-4 text-sm font-medium text-palm">
                      <i className="fa-solid fa-circle-check mr-2" aria-hidden="true" />
                      Votre demande est en cours de traitement, remboursement sous 24 h.
                    </div>
                  ) : !showCancel ? (
                    <button
                      type="button"
                      onClick={() => setShowCancel(true)}
                      className="mt-4 min-h-[44px] rounded-full bg-secondary px-5 py-2.5 text-sm font-semibold text-secondary-foreground transition-all duration-300 hover:bg-destructive hover:text-destructive-foreground cursor-pointer"
                    >
                      Demander l&apos;annulation et le remboursement
                    </button>
                  ) : (
                    <form
                      className="mt-4 space-y-3 min-w-0"
                      onSubmit={(e) => {
                        e.preventDefault();
                        refundMutation.mutate({
                          reference: reservation.reference,
                          email: email.trim(),
                          holder: bankForm.holder,
                          iban: bankForm.iban,
                          bic: bankForm.bic,
                        });
                      }}
                    >
                      <label className="block w-full space-y-1.5 text-sm min-w-0">
                        <span className="block text-xs font-medium text-muted-foreground">
                          Titulaire du compte
                        </span>
                        <input
                          required
                          placeholder="Titulaire du compte"
                          value={bankForm.holder}
                          onChange={(e) => setBankForm({ ...bankForm, holder: e.target.value })}
                          className="w-full min-h-[44px] rounded-2xl border border-border bg-background px-4 py-3 text-sm"
                        />
                      </label>
                      <label className="block w-full space-y-1.5 text-sm min-w-0">
                        <span className="block text-xs font-medium text-muted-foreground">
                          IBAN
                        </span>
                        <input
                          required
                          placeholder="IBAN"
                          value={bankForm.iban}
                          onChange={(e) => setBankForm({ ...bankForm, iban: e.target.value })}
                          className="w-full min-h-[44px] rounded-2xl border border-border bg-background px-4 py-3 text-sm"
                        />
                      </label>
                      <label className="block w-full space-y-1.5 text-sm min-w-0">
                        <span className="block text-xs font-medium text-muted-foreground">
                          BIC
                        </span>
                        <input
                          required
                          placeholder="BIC"
                          value={bankForm.bic}
                          onChange={(e) => setBankForm({ ...bankForm, bic: e.target.value })}
                          className="w-full min-h-[44px] rounded-2xl border border-border bg-background px-4 py-3 text-sm"
                        />
                      </label>
                      <div className="flex flex-wrap gap-2 pt-1">
                        <button
                          type="submit"
                          disabled={refundMutation.isPending}
                          className="gradient-lagoon min-h-[44px] rounded-full px-6 py-3 text-sm font-semibold text-primary-foreground shadow-soft disabled:opacity-50 cursor-pointer"
                        >
                          {refundMutation.isPending ? "Envoi en cours..." : "Confirmer l'annulation"}
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowCancel(false)}
                          className="min-h-[44px] rounded-full bg-secondary px-5 py-3 text-sm font-semibold text-secondary-foreground transition-colors hover:bg-muted cursor-pointer"
                        >
                          Fermer
                        </button>
                      </div>
                      {refundMutation.isError && (
                        <p className="text-sm text-destructive">
                          {(refundMutation.error as Error).message}
                        </p>
                      )}
                    </form>
                  )}
                </div>
              )}

              {/* Message si demande de remboursement en cours */}
              {reservation.status === "refund_pending" && (
                <div className="rounded-3xl border border-palm/30 bg-palm/10 p-6 text-sm font-medium text-palm">
                  <i className="fa-solid fa-clock mr-2" aria-hidden="true" />
                  Votre demande est en cours de traitement, remboursement sous 24 h.
                </div>
              )}
            </div>
          );
        })()}

        <p className="mt-10 text-center text-sm text-muted-foreground">
          Pas encore de dossier ?{" "}
          <Link to="/villas" className="font-semibold text-primary hover:underline">
            Découvrir nos villas
          </Link>
        </p>
      </section>
    </SiteLayout>
  );
}
