import { useQuery } from "@tanstack/react-query";
import {
  BALANCE_NOTICE,
  CAUTION_NOTICE,
  SCHEDULE_LABEL,
  SITE_NAME,
  WHATSAPP_DISPLAY,
  WHATSAPP_LINK,
  computeBalance,
  computeBreakdown,
  isPartial,
  paymentOptionLabel,
  requiresDeposit,
} from "@/lib/site";
import { STATUS_LABELS, bankSettingsQuery, formatDateFr, formatEUR } from "@/lib/villas";

// ─── Type ──────────────────────────────────────────────────────────────────

export type VoucherReservation = {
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
  price_per_person: number;
  cleaning_fee?: number | null;
  deposit: number;
  total_amount: number;
  amount_paid: number;
  amount_due_now: number;
  payment_option: string;
  status: string;
  created_at?: string | null;
  pricing_threshold?: number | null;
  pricing_threshold_used?: number | null;
  standard_amount?: number | null;
  surcharge_amount?: number | null;
  villas?: {
    name: string;
    location: string;
    pricing_threshold?: number | null;
    capacity?: number | null;
  } | null;
};

// ─── Helpers ───────────────────────────────────────────────────────────────

/** Retourne le breakdown depuis les valeurs stockées, ou recalcule en repli. */
function getBreakdown(r: VoucherReservation) {
  const cleaningFee = Number(r.cleaning_fee ?? 0);
  const capacity = (r.villas as { capacity?: number | null } | null | undefined)?.capacity;
  // Repli : recalcul si les champs stockés sont absents (anciennes réservations)
  if (r.standard_amount == null || r.surcharge_amount == null) {
    const threshold = r.pricing_threshold_used ?? r.villas?.pricing_threshold ?? r.pricing_threshold;
    return computeBreakdown(Number(r.price_per_person), r.guests, r.nights, threshold, capacity, cleaningFee);
  }
  // Lecture des valeurs enregistrées
  const standardAmount = Number(r.standard_amount);
  const surchargeAmount = Number(r.surcharge_amount);
  const total = Number(r.total_amount);
  const threshold = r.pricing_threshold_used ?? r.villas?.pricing_threshold ?? r.pricing_threshold;
  const tEffective =
    threshold != null && Number(threshold) > 0
      ? Number(threshold)
      : capacity != null && Number(capacity) > 0
        ? Number(capacity)
        : 0;
  const hasSurcharge = surchargeAmount > 0;
  const standardGuests = hasSurcharge && tEffective > 0 ? Math.min(r.guests, tEffective) : r.guests;
  const surchargedGuests = hasSurcharge ? Math.max(0, r.guests - standardGuests) : 0;
  const p = Number(r.price_per_person);
  return {
    standardAmount,
    surchargeAmount,
    cleaningFee,
    total,
    standardGuests,
    surchargedGuests,
    standardPricePerPerson: p,
    surchargedPricePerPerson: Math.round(p * 1.15 * 100) / 100,
    hasSurcharge,
  };
}

function formatPaymentBreakdownText(
  paymentOption: string,
  dueNow: number,
  caution: number,
): string {
  const hasDeposit = requiresDeposit(paymentOption);
  const stayPart = hasDeposit
    ? Math.max(0, Math.round((dueNow - caution) * 100) / 100)
    : dueNow;
  const label = paymentOptionLabel(paymentOption);

  if (isPartial(paymentOption)) {
    return hasDeposit
      ? `${label} (acompte de ${formatEUR(stayPart)} + caution de ${formatEUR(caution)})`
      : `${label} (acompte de ${formatEUR(stayPart)})`;
  }
  return hasDeposit
    ? `${label} (règlement total de ${formatEUR(stayPart)} + caution de ${formatEUR(caution)})`
    : `${label} (règlement total de ${formatEUR(stayPart)})`;
}

// ─── Composant ─────────────────────────────────────────────────────────────

export function ReservationVoucher({
  reservation,
  kind,
}: {
  reservation: VoucherReservation;
  kind: "demande" | "confirmation";
}) {
  const { data: bank } = useQuery(bankSettingsQuery());
  const bd = getBreakdown(reservation);
  const balance = computeBalance(reservation);
  const { dueNow, laterAmount, remainingAmount, dueDate, immediate, settled } = balance;
  const hasDeposit = requiresDeposit(reservation.payment_option);
  const caution = Number(reservation.deposit);
  const paid = Number(reservation.amount_paid);

  const isConfirmation = kind === "confirmation";

  return (
    <div className="rounded-3xl border border-border bg-card p-4 sm:p-6 shadow-soft print:border-0 print:shadow-none min-w-0 w-full max-w-full">

      {/* ── En-tête ─────────────────────────────────────────────────── */}
      <div className="flex flex-col gap-3 border-b border-border pb-4 sm:flex-row sm:items-start sm:justify-between min-w-0">
        <div className="min-w-0">
          <p className="font-display text-2xl break-words [overflow-wrap:anywhere]">{SITE_NAME}</p>
          <p className="text-xs uppercase tracking-[0.16em] text-muted-foreground leading-relaxed">
            {isConfirmation ? "Confirmation de réservation" : "Demande de réservation"}
          </p>
        </div>
        <div className="sm:text-right min-w-0">
          <p className="text-xs uppercase tracking-[0.16em] text-muted-foreground">Référence</p>
          <p className="font-display text-lg sm:text-xl tracking-wider text-primary break-words [overflow-wrap:anywhere]">
            {reservation.reference}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Statut :{" "}
            <span className={`font-semibold ${isConfirmation ? "text-palm" : "text-amber-700"}`}>
              {isConfirmation
                ? "Paiement confirmé"
                : STATUS_LABELS[reservation.status] ?? reservation.status}
            </span>
          </p>
          {reservation.created_at && (
            <p className="text-xs text-muted-foreground">
              Demande du {formatDateFr(reservation.created_at)}
            </p>
          )}
        </div>
      </div>

      {/* ── Corps : villa + client | montants ───────────────────────── */}
      <div className="grid grid-cols-1 gap-5 py-5 md:grid-cols-2 md:gap-6 min-w-0">

        {/* Colonne gauche : villa & client */}
        <div className="space-y-2 text-sm min-w-0 break-words [overflow-wrap:anywhere]">
          <h3 className="font-display text-lg break-words [overflow-wrap:anywhere]">{reservation.villas?.name ?? "Villa"}</h3>
          <p className="text-muted-foreground break-words [overflow-wrap:anywhere]">
            <i className="fa-solid fa-location-dot mr-1.5 text-primary" aria-hidden="true" />
            {reservation.villas?.location ?? "Guadeloupe"}
          </p>
          <p className="break-words [overflow-wrap:anywhere]">
            <span className="text-muted-foreground">Client : </span>
            {reservation.guest_name}
          </p>
          {reservation.guest_email && (
            <p className="break-words [overflow-wrap:anywhere]">
              <span className="text-muted-foreground">E-mail : </span>
              {reservation.guest_email}
            </p>
          )}
          {reservation.guest_phone && (
            <p className="break-words [overflow-wrap:anywhere]">
              <span className="text-muted-foreground">Téléphone : </span>
              {reservation.guest_phone}
            </p>
          )}
          {reservation.guest_address && (
            <p className="break-words [overflow-wrap:anywhere]">
              <span className="text-muted-foreground">Adresse : </span>
              {reservation.guest_address}
            </p>
          )}
          <p>
            <span className="text-muted-foreground">Arrivée : </span>
            {formatDateFr(reservation.check_in)} à 10h00
          </p>
          <p>
            <span className="text-muted-foreground">Départ : </span>
            {formatDateFr(reservation.check_out)} avant 15h00
          </p>
          <p>
            <span className="text-muted-foreground">Séjour : </span>
            Adultes : {reservation.guests}, enfants : {Number(reservation.children ?? 0)} (gratuits) ·{" "}
            {reservation.nights} nuit{reservation.nights > 1 ? "s" : ""}
          </p>
          <p className="text-xs text-muted-foreground">{SCHEDULE_LABEL}</p>
        </div>

        {/* Colonne droite : détail montant */}
        <div className="space-y-2 rounded-2xl bg-secondary/50 p-4 sm:p-5 text-sm min-w-0 w-full max-w-full break-words [overflow-wrap:anywhere]">
          <p className="font-semibold">Détail du séjour</p>

          {/* Hébergement */}
          {bd.hasSurcharge ? (
            <div className="space-y-1 text-xs text-muted-foreground">
              <p className="break-words">
                {bd.standardGuests} adulte{bd.standardGuests > 1 ? "s" : ""} × {reservation.nights} nuit{reservation.nights > 1 ? "s" : ""}{" "}
                × {formatEUR(bd.standardPricePerPerson)}{" "}
                = <strong className="text-foreground">{formatEUR(bd.standardAmount)}</strong>
              </p>
              <p className="text-amber-800 font-medium break-words">
                + {bd.surchargedGuests} adulte{bd.surchargedGuests > 1 ? "s" : ""} × {reservation.nights} nuit{reservation.nights > 1 ? "s" : ""}{" "}
                × {formatEUR(bd.surchargedPricePerPerson)} (+15 %){" "}
                = <strong className="text-foreground">{formatEUR(bd.surchargeAmount)}</strong>
              </p>
            </div>
          ) : (
            <p className="text-muted-foreground break-words text-xs">
              {reservation.guests} adulte{reservation.guests > 1 ? "s" : ""} × {reservation.nights} nuit{reservation.nights > 1 ? "s" : ""}{" "}
              × {formatEUR(Number(reservation.price_per_person))}{" "}
              = <strong className="text-foreground">{formatEUR(bd.standardAmount)}</strong>
            </p>
          )}

          {Number(reservation.children ?? 0) > 0 && (
            <div className="flex justify-between gap-2 flex-wrap text-xs text-muted-foreground">
              <span>Enfants (gratuits) : {Number(reservation.children ?? 0)}</span>
              <span>{formatEUR(0)}</span>
            </div>
          )}

          <div className="flex justify-between gap-2 flex-wrap text-xs text-muted-foreground">
            <span>Frais de ménage</span>
            <span>{formatEUR(bd.cleaningFee)}</span>
          </div>

          <div className="flex justify-between gap-2 flex-wrap border-t border-border pt-1.5 font-semibold">
            <span>Total du séjour</span>
            <span>{formatEUR(bd.total)}</span>
          </div>

          {/* Caution — séparée, hors total */}
          <div className="mt-1 rounded-xl border border-border/60 bg-background/60 px-3 py-2 text-xs">
            {hasDeposit ? (
              <p>
                <span className="font-semibold">Caution {formatEUR(caution)}</span> — incluse dans le
                montant à régler maintenant. {CAUTION_NOTICE}
              </p>
            ) : (
              <p>
                <span className="font-semibold">Caution {formatEUR(caution)}</span> — à régler sur
                place à l&apos;arrivée. {CAUTION_NOTICE}
              </p>
            )}
          </div>

          {/* À régler maintenant */}
          <div className="rounded-xl border border-primary/40 bg-primary/5 px-3 py-2.5 space-y-1">
            <p className="font-semibold text-sm">
              <i className="fa-solid fa-euro-sign mr-1.5 text-primary" aria-hidden="true" />
              À régler maintenant : {formatEUR(dueNow)}
            </p>
            <p className="text-xs text-muted-foreground">
              {formatPaymentBreakdownText(reservation.payment_option, dueNow, caution)}
            </p>
          </div>

          {/* Solde différé ou soldé */}
          {laterAmount > 0 ? (
            <div className="rounded-xl border border-amber-400/40 bg-amber-50/60 dark:bg-amber-900/10 px-3 py-2.5 space-y-1 text-xs">
              <p className="font-semibold text-foreground">
                Solde restant à régler : {formatEUR(laterAmount)}
              </p>
              {immediate ? (
                <p className="text-amber-800 font-medium">
                  <i className="fa-solid fa-triangle-exclamation mr-1" aria-hidden="true" />
                  À régler immédiatement (arrivée proche).
                </p>
              ) : dueDate ? (
                <p className="text-muted-foreground">
                  Au plus tard le <strong>{formatDateFr(dueDate)}</strong> (48 h avant l&apos;arrivée).
                </p>
              ) : null}
              <p className="text-muted-foreground italic">{BALANCE_NOTICE}</p>
            </div>
          ) : (
            <div className="rounded-xl bg-palm/10 px-3 py-2 text-center text-xs font-semibold text-palm">
              {isConfirmation
                ? settled
                  ? "Réservation soldée ✓"
                  : `Reste à payer : ${formatEUR(remainingAmount)}`
                : `Paiement total à effectuer maintenant : ${formatEUR(dueNow)} — aucun solde ultérieur.`}
            </div>
          )}

          {/* Détail paiement sur le document de confirmation */}
          {isConfirmation && (
            <div className="space-y-1 border-t border-border pt-2 text-xs text-muted-foreground">
              <div className="flex justify-between gap-2 flex-wrap">
                <span>Montant déjà réglé</span>
                <span className="font-semibold text-foreground">{formatEUR(paid)}</span>
              </div>
              {!settled && (
                <div className="flex justify-between gap-2 flex-wrap">
                  <span>Reste à payer</span>
                  <span className="font-semibold text-foreground">{formatEUR(remainingAmount)}</span>
                </div>
              )}
              {!settled && dueDate && (
                <p className="text-muted-foreground italic">{BALANCE_NOTICE}</p>
              )}
            </div>
          )}
        </div>
      </div>

      {/* ── Coordonnées bancaires ────────────────────────────────────── */}
      {bank && (
        <div className="rounded-2xl border border-border bg-secondary/30 p-4 text-sm space-y-2 min-w-0 w-full max-w-full">
          <p className="font-semibold">
            <i className="fa-solid fa-building-columns mr-2 text-primary" aria-hidden="true" />
            Coordonnées bancaires pour le virement
          </p>
          <dl className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 text-xs min-w-0">
            {[
              ["Titulaire", bank.account_holder],
              ["Banque", bank.bank_name],
              ["IBAN", bank.iban],
              ["BIC", bank.bic],
            ].map(([label, value]) => (
              <div key={label} className="min-w-0">
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="font-semibold break-words [overflow-wrap:anywhere]">{value}</dd>
              </div>
            ))}
          </dl>
          <p className="text-xs font-medium text-primary break-words [overflow-wrap:anywhere]">
            <i className="fa-solid fa-triangle-exclamation mr-1.5" aria-hidden="true" />
            Indiquez obligatoirement la référence{" "}
            <strong>{reservation.reference}</strong> dans le motif du virement.
          </p>
        </div>
      )}

      {/* ── Instruction d'envoi par WhatsApp ─────────────────────────── */}
      <div className="mt-3 rounded-2xl border border-emerald-500/30 bg-emerald-500/5 p-3.5 text-xs text-muted-foreground space-y-1">
        <p className="font-semibold text-foreground">
          <i className="fa-brands fa-whatsapp mr-1.5 text-emerald-600" aria-hidden="true" />
          Envoi sur WhatsApp
        </p>
        {isConfirmation ? (
          <p>
            Pour toute question ou transmission de reçu, contactez-nous sur WhatsApp au{" "}
            <a
              href={WHATSAPP_LINK}
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold text-foreground underline-offset-2 hover:underline"
            >
              {WHATSAPP_DISPLAY}
            </a>{" "}
            en indiquant votre référence <strong>{reservation.reference}</strong>.
          </p>
        ) : (
          <p>
            Envoyez ce justificatif (capture d&apos;écran ou fichier téléchargé) sur WhatsApp au{" "}
            <a
              href={WHATSAPP_LINK}
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold text-foreground underline-offset-2 hover:underline"
            >
              {WHATSAPP_DISPLAY}
            </a>{" "}
            en indiquant votre référence <strong>{reservation.reference}</strong> (pensez à joindre
            vous-même le fichier ou la capture dans WhatsApp). Après votre virement, envoyez
            également le reçu sur WhatsApp et suivez votre dossier sur la page{" "}
            <strong>Suivre ma réservation</strong> avec votre référence et votre adresse e-mail.
          </p>
        )}
      </div>

      {/* ── Pied de page : tampon + signature ───────────────────────── */}
      <div className="mt-5 flex flex-wrap items-end justify-between gap-6 border-t border-border pt-5">
        <div className="relative shrink-0">
          <div className="flex size-24 sm:size-28 rotate-[-8deg] items-center justify-center rounded-full border-4 border-primary/70 text-center text-primary/80">
            <div className="flex size-20 sm:size-24 flex-col items-center justify-center rounded-full border border-dashed border-primary/50">
              <span className="font-display text-xs sm:text-sm leading-tight">{SITE_NAME}</span>
              <span className="mt-1 text-[8px] uppercase tracking-[0.2em]">Guadeloupe</span>
              <span className="mt-1 text-[8px] uppercase tracking-[0.14em]">Réservation</span>
            </div>
          </div>
        </div>
        <div className="text-right min-w-0">
          <p className="font-signature text-3xl sm:text-4xl leading-none text-foreground">{SITE_NAME}</p>
          <p className="mt-1 text-xs text-muted-foreground">Signature du gestionnaire</p>
        </div>
      </div>
    </div>
  );
}

export type VoucherBankInfo = {
  account_holder: string;
  bank_name: string;
  iban: string;
  bic: string;
};

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Génère et télécharge le justificatif de réservation au format HTML autonome imprimable. */
export function downloadReservationVoucher(
  reservation: VoucherReservation,
  kind: "demande" | "confirmation",
  bank?: VoucherBankInfo | null,
) {
  if (typeof window === "undefined") return;

  const bd = getBreakdown(reservation);
  const balance = computeBalance(reservation);
  const hasDeposit = requiresDeposit(reservation.payment_option);
  const caution = Number(reservation.deposit);
  const childrenCount = Number(reservation.children ?? 0);
  const isConfirmation = kind === "confirmation";
  const statusLabel = isConfirmation
    ? "Paiement confirmé"
    : STATUS_LABELS[reservation.status] ?? reservation.status;

  const accommodationLines = bd.hasSurcharge
    ? `
      <div class="row"><span>${bd.standardGuests} adulte${bd.standardGuests > 1 ? "s" : ""} &times; ${reservation.nights} nuit${reservation.nights > 1 ? "s" : ""} &times; ${escapeHtml(formatEUR(bd.standardPricePerPerson))}</span><strong>${escapeHtml(formatEUR(bd.standardAmount))}</strong></div>
      <div class="row surcharge"><span>+ ${bd.surchargedGuests} adulte${bd.surchargedGuests > 1 ? "s" : ""} &times; ${reservation.nights} nuit${reservation.nights > 1 ? "s" : ""} &times; ${escapeHtml(formatEUR(bd.surchargedPricePerPerson))} (+15 %)</span><strong>${escapeHtml(formatEUR(bd.surchargeAmount))}</strong></div>
    `
    : `
      <div class="row"><span>${reservation.guests} adulte${reservation.guests > 1 ? "s" : ""} &times; ${reservation.nights} nuit${reservation.nights > 1 ? "s" : ""} &times; ${escapeHtml(formatEUR(Number(reservation.price_per_person)))}</span><strong>${escapeHtml(formatEUR(bd.standardAmount))}</strong></div>
    `;

  const childrenLine =
    childrenCount > 0
      ? `<div class="row"><span>Enfants (gratuits) : ${childrenCount}</span><span>${escapeHtml(formatEUR(0))}</span></div>`
      : "";

  const balanceBlock =
    balance.laterAmount > 0
      ? `
        <div class="box warn">
          <p class="strong">Solde restant à régler : ${escapeHtml(formatEUR(balance.laterAmount))}</p>
          ${balance.immediate
        ? `<p class="surcharge">À régler immédiatement (arrivée proche).</p>`
        : balance.dueDate
          ? `<p>Au plus tard le <strong>${escapeHtml(formatDateFr(balance.dueDate))}</strong> (48 h avant l'arrivée).</p>`
          : ""
      }
          <p class="italic">${escapeHtml(BALANCE_NOTICE)}</p>
        </div>
      `
      : `<div class="box ok"><p class="strong">${isConfirmation ? (balance.settled ? "Réservation soldée ✓" : `Reste à payer : ${escapeHtml(formatEUR(balance.remainingAmount))}`) : `Paiement total à effectuer maintenant : ${escapeHtml(formatEUR(balance.dueNow))} — aucun solde ultérieur.`}</p></div>`;

  const bankBlock = bank
    ? `
      <div class="section bank">
        <h3>Coordonnées bancaires pour le virement</h3>
        <div class="bank-grid">
          <div><span class="label">Titulaire</span><div class="strong">${escapeHtml(bank.account_holder)}</div></div>
          <div><span class="label">Banque</span><div class="strong">${escapeHtml(bank.bank_name)}</div></div>
          <div><span class="label">IBAN</span><div class="strong break">${escapeHtml(bank.iban)}</div></div>
          <div><span class="label">BIC</span><div class="strong">${escapeHtml(bank.bic)}</div></div>
        </div>
        <p class="accent strong">Indiquez obligatoirement la référence ${escapeHtml(reservation.reference)} dans le motif du virement.</p>
      </div>
    `
    : "";

  const whatsappNote = `Envoyez ce justificatif (capture d'écran ou fichier téléchargé) sur WhatsApp au ${escapeHtml(WHATSAPP_DISPLAY)} en indiquant votre référence <strong>${escapeHtml(reservation.reference)}</strong> (pensez à joindre vous-même le fichier ou la capture dans WhatsApp). Après validation et virement, envoyez également le reçu du virement sur WhatsApp et suivez votre réservation sur la page <strong>Suivre ma réservation</strong> avec votre référence et votre adresse e-mail.`;

  const html = `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Justificatif ${escapeHtml(reservation.reference)} — ${escapeHtml(SITE_NAME)}</title>
  <style>
    * { box-sizing: border-box; }
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #1f2937; background: #f8fafc; margin: 0; padding: 24px; line-height: 1.5; }
    .action-bar { max-width: 760px; margin: 0 auto 16px auto; display: flex; justify-content: flex-end; }
    .btn-print {
      background: #0f766e;
      color: #ffffff;
      border: none;
      border-radius: 9999px;
      padding: 10px 22px;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 8px;
      box-shadow: 0 2px 6px rgba(15, 118, 110, 0.25);
      font-family: inherit;
    }
    .btn-print:hover { background: #115e59; }
    .card { max-width: 760px; margin: 0 auto; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 20px; padding: 28px; }
    .header { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; border-bottom: 1px solid #e2e8f0; padding-bottom: 16px; flex-wrap: wrap; }
    h1 { margin: 0; font-size: 24px; }
    h2 { margin: 0 0 6px; font-size: 18px; }
    h3 { margin: 0 0 10px; font-size: 15px; }
    .muted { color: #64748b; font-size: 13px; }
    .ref { font-size: 20px; font-weight: 700; color: #0f766e; letter-spacing: 0.06em; }
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 20px; padding: 20px 0; }
    .panel { background: #f1f5f9; border-radius: 14px; padding: 16px; font-size: 13px; }
    .row { display: flex; justify-content: space-between; gap: 12px; margin: 6px 0; }
    .total { border-top: 1px solid #cbd5e1; padding-top: 8px; margin-top: 8px; font-weight: 700; font-size: 15px; }
    .box { border-radius: 10px; padding: 10px 12px; margin-top: 10px; font-size: 12px; }
    .box p { margin: 3px 0; }
    .box.primary { background: #f0fdfa; border: 1px solid #5eead4; }
    .box.caution { background: #ffffff; border: 1px solid #e2e8f0; }
    .box.warn { background: #fffbeb; border: 1px solid #fcd34d; }
    .box.ok { background: #ecfdf5; border: 1px solid #6ee7b7; color: #047857; text-align: center; }
    .section { border-radius: 14px; padding: 16px; margin-top: 14px; font-size: 13px; }
    .bank { background: #f8fafc; border: 1px solid #e2e8f0; }
    .bank-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 10px; margin-bottom: 10px; }
    .whatsapp { background: #ecfdf5; border: 1px solid #a7f3d0; }
    .label { display: block; font-size: 11px; text-transform: uppercase; letter-spacing: 0.08em; color: #64748b; }
    .strong { font-weight: 600; }
    .accent { color: #0f766e; }
    .surcharge { color: #92400e; font-weight: 600; }
    .italic { font-style: italic; color: #64748b; }
    .break { overflow-wrap: anywhere; word-break: break-word; }
    .info { min-width: 0; overflow-wrap: anywhere; word-break: break-word; }
    .info p { margin: 5px 0; font-size: 13px; overflow-wrap: anywhere; word-break: break-word; }
    .info h2 { overflow-wrap: anywhere; word-break: break-word; }
    .footer { display: flex; justify-content: space-between; align-items: flex-end; gap: 20px; border-top: 1px solid #e2e8f0; margin-top: 24px; padding-top: 20px; }
    .stamp-container { position: relative; flex-shrink: 0; }
    .stamp-circle {
      width: 104px;
      height: 104px;
      border: 3.5px solid #0f766e;
      border-radius: 50%;
      display: flex;
      align-items: center;
      justify-content: center;
      transform: rotate(-8deg);
      color: #0f766e;
      text-align: center;
      box-sizing: border-box;
    }
    .stamp-inner-circle {
      width: 86px;
      height: 86px;
      border: 1px dashed rgba(15, 118, 110, 0.65);
      border-radius: 50%;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      box-sizing: border-box;
      padding: 4px;
    }
    .stamp-brand {
      font-family: Georgia, "Times New Roman", serif;
      font-size: 11px;
      font-weight: 700;
      line-height: 1.1;
      text-transform: uppercase;
      letter-spacing: 0.05em;
    }
    .stamp-loc {
      font-size: 8px;
      text-transform: uppercase;
      letter-spacing: 0.2em;
      margin-top: 3px;
      font-weight: 600;
    }
    .stamp-tag {
      font-size: 7.5px;
      text-transform: uppercase;
      letter-spacing: 0.14em;
      margin-top: 2px;
      opacity: 0.9;
    }
    .signature-container { text-align: right; min-width: 0; }
    .signature-text {
      font-family: "Caveat", "Brush Script MT", "Segoe Script", "Lucida Handwriting", cursive;
      font-size: 34px;
      line-height: 1;
      color: #1f2937;
      margin: 0;
      font-style: italic;
    }
    .signature-label {
      margin-top: 4px;
      font-size: 11px;
      color: #64748b;
    }
    @media print {
      body { background: #ffffff; padding: 0; }
      .card { border: none; padding: 0; max-width: 100%; }
      .no-print { display: none !important; }
    }
  </style>
</head>
<body>
  <div class="no-print action-bar">
    <button type="button" class="btn-print" onclick="window.print()">
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9V2h12v7M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><path d="M6 14h12v8H6z"/></svg>
      Imprimer / Enregistrer en PDF
    </button>
  </div>
  <div class="card">
    <div class="header">
      <div>
        <h1>${escapeHtml(SITE_NAME)}</h1>
        <div class="muted">${isConfirmation ? "CONFIRMATION DE RÉSERVATION" : "DEMANDE DE RÉSERVATION"}</div>
      </div>
      <div style="text-align:right">
        <div class="label">Référence</div>
        <div class="ref">${escapeHtml(reservation.reference)}</div>
        <div class="muted">Statut : <strong style="color:#0f766e">${escapeHtml(statusLabel)}</strong></div>
        ${reservation.created_at ? `<div class="muted">Demande du ${escapeHtml(formatDateFr(reservation.created_at))}</div>` : ""}
      </div>
    </div>

    <div class="grid">
      <div class="info">
        <h2>${escapeHtml(reservation.villas?.name ?? "Villa")}</h2>
        <p class="muted">${escapeHtml(reservation.villas?.location ?? "Guadeloupe")}</p>
        <p><span class="muted">Client : </span>${escapeHtml(reservation.guest_name)}</p>
        ${reservation.guest_email ? `<p><span class="muted">E-mail : </span>${escapeHtml(reservation.guest_email)}</p>` : ""}
        ${reservation.guest_phone ? `<p><span class="muted">Téléphone : </span>${escapeHtml(reservation.guest_phone)}</p>` : ""}
        ${reservation.guest_address ? `<p><span class="muted">Adresse : </span>${escapeHtml(reservation.guest_address)}</p>` : ""}
        <p><span class="muted">Arrivée : </span>${escapeHtml(formatDateFr(reservation.check_in))} à 10h00</p>
        <p><span class="muted">Départ : </span>${escapeHtml(formatDateFr(reservation.check_out))} avant 15h00</p>
        <p><span class="muted">Séjour : </span>Adultes : ${reservation.guests}, enfants : ${childrenCount} (gratuits) &middot; ${reservation.nights} nuit${reservation.nights > 1 ? "s" : ""}</p>
        <p class="muted">${escapeHtml(SCHEDULE_LABEL)}</p>
      </div>

      <div class="panel">
        <h3>Détail du séjour</h3>
        ${accommodationLines}
        ${childrenLine}
        <div class="row"><span>Frais de ménage</span><span>${escapeHtml(formatEUR(bd.cleaningFee))}</span></div>
        <div class="row total"><span>Total du séjour</span><span>${escapeHtml(formatEUR(bd.total))}</span></div>

        <div class="box caution">
          <p><span class="strong">Caution ${escapeHtml(formatEUR(caution))}</span> — ${hasDeposit ? "incluse dans le montant à régler maintenant." : "à régler sur place à l'arrivée."} ${escapeHtml(CAUTION_NOTICE)}</p>
        </div>

        <div class="box primary">
          <p class="strong">À régler maintenant : ${escapeHtml(formatEUR(balance.dueNow))}</p>
          <p class="muted">${escapeHtml(formatPaymentBreakdownText(reservation.payment_option, balance.dueNow, caution))}</p>
        </div>

        ${balanceBlock}
      </div>
    </div>

    ${bankBlock}

    <div class="section whatsapp">
      <h3>Envoi de votre justificatif sur WhatsApp</h3>
      <p style="margin:0">${whatsappNote}</p>
    </div>

    <div class="footer">
      <div class="stamp-container">
        <div class="stamp-circle">
          <div class="stamp-inner-circle">
            <span class="stamp-brand">${escapeHtml(SITE_NAME)}</span>
            <span class="stamp-loc">GUADELOUPE</span>
            <span class="stamp-tag">RÉSERVATION</span>
          </div>
        </div>
      </div>
      <div class="signature-container">
        <p class="signature-text">${escapeHtml(SITE_NAME)}</p>
        <p class="signature-label">Signature du gestionnaire</p>
      </div>
    </div>
  </div>
</body>
</html>`;

  const blob = new Blob([html], { type: "text/html;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  const safeRef = reservation.reference.replace(/[^A-Za-z0-9_-]/g, "");
  link.href = url;
  link.download = `justificatif-${safeRef || "reservation"}.html`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
