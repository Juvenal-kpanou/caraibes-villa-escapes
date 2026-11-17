import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { SiteLayout } from "@/components/site/SiteLayout";
import { Reveal } from "@/components/site/Reveal";
import { getReservationByReference, requestRefund } from "@/lib/reservations.functions";
import { ReservationVoucher } from "@/components/site/ReservationVoucher";
import type { VoucherReservation } from "@/components/site/ReservationVoucher";
import {
  BALANCE_NOTICE,
  CAUTION_NOTICE,
  computeBalance,
  computeBreakdown,
  paymentOptionLabel,
  requiresDeposit,
} from "@/lib/site";
import { STATUS_LABELS, formatDateFr, formatEUR } from "@/lib/villas";

export const Route = createFileRoute("/ma-reservation")({
  head: () => ({
    meta: [
      { title: "Suivre ma réservation — Antilla Stay" },
      {
        name: "description",
        content:
          "Saisissez votre référence ANT-XXXXXX pour consulter le statut de votre séjour, le montant à régler et nos coordonnées bancaires.",
      },
      { property: "og:title", content: "Suivre ma réservation — Antilla Stay" },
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
              À régler immédiatement (arrivée dans moins de 48 h).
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
  const [showCancel, setShowCancel] = useState(false);
  const [bankForm, setBankForm] = useState({ holder: "", iban: "", bic: "" });

  const mutation = useMutation({
    mutationFn: (payload: { reference: string; email: string }) => lookup({ data: payload }),
    onSuccess: () => setShowCancel(false),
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
      <section className="bg-gradient-to-b from-secondary/40 to-background">
        <div className="mx-auto w-full max-w-3xl px-4 py-14 text-center md:py-20">
          <Reveal>
            <p className="text-xs uppercase tracking-[0.24em] text-primary">
              Suivi de dossier (Sans compte)
            </p>
            <h1 className="mt-2 font-display text-4xl md:text-5xl">Suivre ma réservation</h1>
            <p className="mx-auto mt-4 max-w-xl text-muted-foreground">
              Saisissez la référence reçue lors de votre demande (format ANT-XXXXXX) et l'adresse
              e-mail renseignée lors de votre réservation pour retrouver votre dossier.
            </p>
          </Reveal>
        </div>
      </section>

      <section className="mx-auto w-full max-w-3xl px-4 pb-20">
        <Reveal>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const ref = reference.trim().toUpperCase();
              const mail = email.trim();
              if (ref.length >= 4 && mail.includes("@"))
                mutation.mutate({ reference: ref, email: mail });
            }}
            className="flex flex-col gap-3 rounded-3xl border border-border bg-card p-5 shadow-soft"
          >
            <div className="flex flex-col gap-3 sm:flex-row">
                            <label className="flex items-center justify-between gap-3 rounded-full border border-border px-4 py-2 text-sm">
                <span className="text-muted-foreground">Référence de réservation :</span>
                <input
                  value={reference}
                  onChange={(e) => setReference(e.target.value.toUpperCase())}
                  placeholder="ANT-XXXXXX"
                  className="w-full rounded-full border border-border bg-background px-5 py-3 tracking-[0.12em] outline-none transition focus:border-primary"
                />
              </label>
                              <label className="flex items-center justify-between gap-3 rounded-full border border-border px-4 py-2 text-sm">
                  <span className="text-muted-foreground">E-mail du dossier :</span>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="votre@email.com"
                    className="w-full rounded-full border border-border bg-background px-5 py-3 outline-none transition focus:border-primary"
                  />
                </label>
            </div>
            <button
              type="submit"
              disabled={
                mutation.isPending || reference.trim().length < 4 || !email.trim().includes("@")
              }
              className="rounded-full bg-primary px-6 py-3 font-semibold text-primary-foreground shadow-soft transition-all duration-300 hover:brightness-110 disabled:opacity-60"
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

        {reservation && (
          <div className="mt-8 space-y-6 animate-pop">
            <div className="overflow-hidden rounded-3xl border border-border bg-card shadow-soft">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border p-4 sm:p-6">
                <div>
                  <p className="text-xs uppercase tracking-[0.16em] text-muted-foreground">
                    Référence
                  </p>
                  <p className="font-display text-2xl">{reservation.reference}</p>
                </div>
                <span
                  className={`rounded-full px-4 py-1.5 text-sm font-semibold ${
                    STATUS_STYLES[reservation.status] ?? "bg-secondary text-secondary-foreground"
                  }`}
                >
                  {STATUS_LABELS[reservation.status] ?? reservation.status}
                </span>
              </div>

              <div className="flex flex-col gap-5 p-4 sm:p-6 md:grid md:grid-cols-2 md:gap-6">
                <div className="min-w-0">
                  <h2 className="font-display text-xl break-words">{reservation.villas?.name ?? "Villa"}</h2>
                  {reservation.villas?.location && (
                    <p className="mt-1 text-sm text-muted-foreground">
                      <i
                        className="fa-solid fa-location-dot mr-1.5 text-primary"
                        aria-hidden="true"
                      />
                      {reservation.villas.location}
                    </p>
                  )}
                  <dl className="mt-4 space-y-2 text-sm">
                    <div className="flex justify-between gap-4">
                      <dt className="text-muted-foreground">Arrivée</dt>
                      <dd className="font-semibold">{formatDateFr(reservation.check_in)}</dd>
                    </div>
                    <div className="flex justify-between gap-4">
                      <dt className="text-muted-foreground">Départ</dt>
                      <dd className="font-semibold">{formatDateFr(reservation.check_out)}</dd>
                    </div>
                    <div className="flex justify-between gap-4">
                      <dt className="text-muted-foreground">Voyageurs</dt>
                      <dd className="font-semibold text-right">
                        Adultes : {reservation.guests}, enfants : {Number(reservation.children ?? 0)} (gratuits)
                      </dd>
                    </div>
                    <div className="flex justify-between gap-4">
                      <dt className="text-muted-foreground">Titulaire</dt>
                      <dd className="font-semibold break-words text-right min-w-0 max-w-[60%]">{reservation.guest_name}</dd>
                    </div>
                    {Boolean(reservation.guest_address) && (
                      <div className="flex justify-between gap-4">
                        <dt className="text-muted-foreground shrink-0">Adresse</dt>
                        <dd className="font-semibold text-right break-words min-w-0">
                          {reservation.guest_address}
                        </dd>
                      </div>
                    )}
                  </dl>
                </div>

                <TrackingBreakdown reservation={reservation} />
              </div>
            </div>

            {result?.bank && reservation.status !== "cancelled" && (
              <div className="rounded-3xl border border-border bg-card p-6 shadow-soft">
                <h3 className="font-display text-xl">
                  <i
                    className="fa-solid fa-building-columns mr-2 text-primary"
                    aria-hidden="true"
                  />
                  Régler par virement
                </h3>
                <p className="mt-2 text-sm text-muted-foreground">
                  Indiquez la référence <strong>{reservation.reference}</strong> dans le libellé du
                  virement.
                </p>
                <dl className="mt-4 grid gap-3 sm:grid-cols-2">
                  {[
                    ["Titulaire", result.bank.account_holder],
                    ["Banque", result.bank.bank_name],
                    ["IBAN", result.bank.iban],
                    ["BIC", result.bank.bic],
                  ].map(([label, value]) => (
                    <div key={label} className="rounded-2xl bg-secondary/50 p-4">
                      <dt className="text-xs uppercase tracking-[0.16em] text-muted-foreground">
                        {label}
                      </dt>
                      <dd className="mt-1 font-semibold">{value}</dd>
                    </div>
                  ))}
                </dl>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="mt-5 rounded-full bg-secondary px-5 py-2.5 text-sm font-semibold text-secondary-foreground transition-all duration-300 hover:bg-primary hover:text-primary-foreground"
                >
                  <i className="fa-solid fa-print mr-2" aria-hidden="true" />
                  Imprimer le justificatif
                </button>
              </div>
            )}

            <ReservationVoucher
              reservation={reservation as unknown as VoucherReservation}
              kind={reservation.status === "confirmed" ? "confirmation" : "demande"}
            />

            {["pending", "confirmed"].includes(reservation.status) && (
              <div className="rounded-3xl border border-border bg-card p-6 shadow-soft">
                <h3 className="font-display text-xl">
                  <i className="fa-solid fa-rotate-left mr-2 text-primary" aria-hidden="true" />
                  Annuler ma réservation
                </h3>
                <p className="mt-2 text-sm text-muted-foreground">
                  L'annulation est gratuite. Indiquez vos coordonnées bancaires pour recevoir le
                  remboursement.
                </p>
                {!showCancel ? (
                  <button
                    type="button"
                    onClick={() => setShowCancel(true)}
                    className="mt-4 rounded-full bg-secondary px-5 py-2.5 text-sm font-semibold text-secondary-foreground transition-all duration-300 hover:bg-destructive hover:text-destructive-foreground"
                  >
                    Annuler ma réservation
                  </button>
                ) : (
                  <form
                    className="mt-4 space-y-3"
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
                    <input
                      required
                      placeholder="Titulaire du compte"
                      value={bankForm.holder}
                      onChange={(e) => setBankForm({ ...bankForm, holder: e.target.value })}
                      className="w-full rounded-full border border-border bg-background px-4 py-3 text-sm"
                    />
                    <input
                      required
                      placeholder="IBAN"
                      value={bankForm.iban}
                      onChange={(e) => setBankForm({ ...bankForm, iban: e.target.value })}
                      className="w-full rounded-full border border-border bg-background px-4 py-3 text-sm"
                    />
                    <input
                      required
                      placeholder="BIC"
                      value={bankForm.bic}
                      onChange={(e) => setBankForm({ ...bankForm, bic: e.target.value })}
                      className="w-full rounded-full border border-border bg-background px-4 py-3 text-sm"
                    />
                    <button
                      type="submit"
                      disabled={refundMutation.isPending}
                      className="gradient-lagoon w-full rounded-full px-6 py-3 text-sm font-semibold text-primary-foreground shadow-soft disabled:opacity-50"
                    >
                      {refundMutation.isPending ? "Envoi en cours..." : "Confirmer l'annulation"}
                    </button>
                    {refundMutation.isError && (
                      <p className="text-sm text-destructive">
                        {(refundMutation.error as Error).message}
                      </p>
                    )}
                  </form>
                )}
              </div>
            )}

            {reservation.status === "pending" && (
              <div className="rounded-3xl border border-amber-300 bg-amber-500/10 p-6 text-sm text-amber-900">
                <p className="font-semibold text-base">
                  <i className="fa-solid fa-clock mr-2 text-amber-600" aria-hidden="true" />
                  Demande enregistrée — En attente de vérification du virement
                </p>
                <p className="mt-2 text-amber-800">
                  Votre demande de réservation a bien été prise en compte. Pour valider définitivement
                  votre séjour, merci d'effectuer le virement bancaire ci-dessus en indiquant la référence <strong>{reservation.reference}</strong>.
                  Dès réception et vérification de votre virement par l'administrateur, votre réservation sera
                  confirmée.
                </p>
              </div>
            )}

            {reservation.status === "unfulfilled" && (
              <div className="rounded-3xl border border-destructive/30 bg-destructive/10 p-6 text-sm text-destructive">
                <p className="font-semibold text-base">
                  <i className="fa-solid fa-circle-xmark mr-2" aria-hidden="true" />
                  Demande non aboutie
                </p>
                <p className="mt-2">
                  Votre demande de réservation n'a pas pu être finalisée. Si vous souhaitez effectuer un nouveau
                  séjour, n'hésitez pas à faire une nouvelle demande.
                </p>
              </div>
            )}

            {reservation.status === "expired" && (
              <div className="rounded-3xl border border-border bg-muted/70 p-6 text-sm text-muted-foreground">
                <p className="font-semibold text-base text-foreground">
                  <i className="fa-solid fa-hourglass-end mr-2 text-primary" aria-hidden="true" />
                  Demande expirée
                </p>
                <p className="mt-2">
                <p className="mt-2">
                  Le délai pour la validation du virement a expiré. Les dates du séjour
                  ont été automatiquement libérées dans le calendrier public.
                </p>
                </p>
              </div>
            )}

            {reservation.status === "refund_pending" && (
              <div className="rounded-3xl border border-border bg-sand/30 p-6 text-sm">
                Votre demande de remboursement est en cours de traitement. Le remboursement
                interviendra sous 24h.
              </div>
            )}
            {reservation.status === "refunded" && (
              <div className="rounded-3xl border border-border bg-palm/10 p-6 text-sm">
                Remboursement effectué.
              </div>
            )}
            {reservation.status === "refund_rejected" && (
              <div className="rounded-3xl border border-border bg-destructive/10 p-6 text-sm">
                Votre demande de remboursement a été rejetée. Contactez-nous pour en savoir plus.
              </div>
            )}
          </div>
        )}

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
