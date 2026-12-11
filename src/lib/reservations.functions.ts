import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { computeBreakdown, computeDueNow, computeCommitment, computeTotal, requiresDeposit } from "@/lib/site";
import { fetchUnavailableDatesForVilla } from "@/lib/villas";

const paymentOptionSchema = z.enum([
  "full_with_deposit",
  "full_no_deposit",
  "partial_with_deposit",
  "partial_no_deposit",
]);

const PHONE_ERROR_MESSAGE =
  "Entrez un numéro valide au format international, ex. +590 690 12 34 56";

const guestPhoneSchema = z
  .string()
  .trim()
  .max(30, PHONE_ERROR_MESSAGE)
  .refine((val) => /^\+?[0-9\s.\-()]+$/.test(val), {
    message: PHONE_ERROR_MESSAGE,
  })
  .refine(
    (val) => {
      const digits = val.replace(/\D/g, "");
      return digits.length >= 8 && digits.length <= 15;
    },
    { message: PHONE_ERROR_MESSAGE },
  );

const createSchema = z.object({
  villaId: z.string().uuid(),
  guestName: z.string().trim().min(2).max(120),
  guestEmail: z.string().trim().email().max(255),
  guestPhone: guestPhoneSchema,
  guestAddress: z.string().trim().max(255).optional().or(z.literal("")),
  guests: z.number().int().min(1).max(40),
  children: z.number().int().min(0).max(40).default(0),
  checkIn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  checkOut: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  paymentOption: paymentOptionSchema,
});

const RESERVATION_FIELDS =
  "id, reference, guest_name, guest_email, guest_phone, guest_address, guests, children, check_in, check_out, nights, price_per_night, price_per_person, cleaning_fee, deposit, total_amount, amount_due_now, amount_paid, payment_option, deposit_required, status, created_at, confirmed_at, accepted_at, standard_amount, surcharge_amount, pricing_threshold_used, refund_requested_at, refund_processed_at, villas(name, location, capacity, pricing_threshold, images)";

function makeReference() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const randomBytes = new Uint8Array(10);
  crypto.getRandomValues(randomBytes);
  let code = "";
  for (let i = 0; i < 10; i++) {
    code += alphabet.charAt((randomBytes[i] as number) % alphabet.length);
  }
  // Returns a 14‑character reference (including the "ANT-" prefix)
  return `ANT-${code}`;
}

function eachDate(from: string, to: string) {
  const out: string[] = [];
  const cursor = new Date(`${from}T12:00:00`);
  const end = new Date(`${to}T12:00:00`);
  while (cursor < end) {
    out.push(cursor.toISOString().slice(0, 10));
    cursor.setDate(cursor.getDate() + 1);
  }
  return out;
}

async function getSupabaseServerClient() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin;
}

/** Crée une demande de réservation (public) et renvoie la référence. */
export const createReservation = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => createSchema.parse(data))
  .handler(async ({ data }) => {
    const db = await getSupabaseServerClient();

    const { data: villa, error: villaError } = await db
      .from("villas")
      .select("*")
      .eq("id", data.villaId)
      .eq("is_active", true)
      .maybeSingle();
    if (villaError) throw new Error(villaError.message);
    if (!villa) throw new Error("Cette villa n'est plus disponible.");

    // Contrôle de capacité : adultes + enfants ne doivent jamais dépasser villa.capacity
    if (data.guests + data.children > villa.capacity) {
      throw new Error(
        `Cette villa accueille au maximum ${villa.capacity} personnes (adultes et enfants compris).`,
      );
    }

    // Calculate number of nights based on date difference
    const checkInDate = new Date(`${data.checkIn}T00:00:00`);
    const checkOutDate = new Date(`${data.checkOut}T00:00:00`);
    const diffMs = checkOutDate.getTime() - checkInDate.getTime();
    const nights = Math.round(diffMs / (1000 * 60 * 60 * 24));

    // Validate nights
    if (!Number.isFinite(nights) || nights < 1) {
      throw new Error("La date de départ doit être après la date d'arrivée.");
    }
    if (nights > 60) {
      throw new Error("La durée maximale d'un séjour est de 60 nuits.");
    }
    // Arrival date must not be in the past (compare as ISO strings)
    const minDate = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    if (data.checkIn < minDate) {
      throw new Error("La date d'arrivée ne peut pas être dans le passé.");
    }

    const unavailable = await fetchUnavailableDatesForVilla(db, data.villaId);
    const taken = new Set(unavailable);
    if (eachDate(data.checkIn, data.checkOut).some((d) => taken.has(d))) {
      throw new Error(
        "Certaines dates viennent d'être réservées ou ne sont plus disponibles. Merci de choisir d'autres dates.",
      );
    }

    const pricePerPerson = Number((villa as { price_per_person?: number }).price_per_person ?? 0);
    if (pricePerPerson <= 0) {
      throw new Error("Le tarif de cette villa n'est pas encore renseigné.");
    }
    const deposit = Number(villa.deposit);
    const cleaningFee = Number(villa.cleaning_fee ?? 0);
    const threshold = (villa as { pricing_threshold?: number | null }).pricing_threshold;
    const bd = computeBreakdown(pricePerPerson, data.guests, nights, threshold, villa.capacity, cleaningFee);
    const total = bd.total;
    const dueNow = computeDueNow(data.paymentOption, total, deposit);

    let reference = makeReference();
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const { data: existing } = await db
        .from("reservations")
        .select("id")
        .eq("reference", reference)
        .maybeSingle();
      if (!existing) break;
      reference = makeReference();
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const insertPayload: Record<string, any> = {
      reference,
      villa_id: data.villaId,
      guest_name: data.guestName,
      guest_email: data.guestEmail,
      guest_phone: data.guestPhone,
      guest_address: data.guestAddress || null,
      guests: data.guests,
      children: data.children,
      check_in: data.checkIn,
      check_out: data.checkOut,
      nights,
      price_per_night: Number(villa.price_per_night),
      price_per_person: pricePerPerson,
      cleaning_fee: Number(villa.cleaning_fee),
      deposit,
      total_amount: total,
      amount_due_now: dueNow,
      amount_paid: 0,
      payment_option: data.paymentOption,
      deposit_required: requiresDeposit(data.paymentOption),
      // Détail tarifaire enregistré pour les justificatifs
      standard_amount: bd.standardAmount,
      surcharge_amount: bd.surchargeAmount,
      pricing_threshold_used: threshold ?? null,
      status: "pending",
    };

    // Insert reservation directly; if it fails, abort.
    const { data: created, error: insertError } = await db
      .from("reservations")
      .insert(insertPayload)
      .select(RESERVATION_FIELDS)
      .single();

    if (insertError || !created) {
      console.error("Échec de l'enregistrement de la réservation :", insertError);
      throw new Error(
        "Impossible d'enregistrer la réservation. Merci de réessayer ou de contacter notre support via WhatsApp.",
      );
    }

    return { reference, nights, total, dueNow, reservation: created };
  });



/** Consultation d'un dossier : référence + e-mail du dossier (double vérification). */
export const getReservationByReference = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    z
      .object({
        reference: z.string().trim().min(4).max(20),
        email: z.string().trim().email().max(255),
      })
      .parse(data),
  )
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const reference = data.reference.toUpperCase().trim();
    const email = data.email.toLowerCase().trim();

    // Query using supabaseAdmin only
    const { data: res, error } = await supabaseAdmin
      .from("reservations")
      .select(RESERVATION_FIELDS)
      .eq("reference", reference)
      .maybeSingle();

    if (error) {
      console.error("Erreur lors de la recherche de la réservation :", error);
      throw new Error(error.message);
    }

    const reservation = res ?? null;

    if (!reservation) {
      return { reservation: null, bank: null };
    }

    if (
      String(reservation.guest_email ?? "")
        .trim()
        .toLowerCase() !== email
    ) {
      return { reservation: null, bank: null };
    }

    // Bank settings lookup (still using supabaseAdmin)
    let bank: any = null;
    try {
      const { data: bankData } = await supabaseAdmin
        .from("bank_settings")
        .select("iban, bic, bank_name, account_holder")
        .limit(1)
        .maybeSingle();
      bank = bankData ?? null;
    } catch (e) {
      console.warn("Bank settings lookup failed:", e);
    }

    return { reservation, bank };
  });

/** Client : annulation gratuite directe pour statuts pending et accepted (sans coordonnées bancaires). */
export const cancelReservationByGuest = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    z
      .object({
        reference: z.string().trim().min(4).max(40),
        email: z.string().trim().email().max(255),
      })
      .parse(data),
  )
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const reference = data.reference.trim().toUpperCase();
    const email = data.email.trim().toLowerCase();

    const { data: existing, error } = await supabaseAdmin
      .from("reservations")
      .select("id, status, guest_email")
      .eq("reference", reference)
      .maybeSingle();

    if (error) {
      console.error("Erreur lors de la recherche pour annulation :", error);
      throw new Error("Référence ou e-mail incorrect, ou annulation impossible pour ce statut.");
    }

    if (
      !existing ||
      String(existing.guest_email ?? "")
        .trim()
        .toLowerCase() !== email ||
      !["pending", "accepted"].includes(existing.status)
    ) {
      throw new Error("Référence ou e-mail incorrect, ou annulation impossible pour ce statut.");
    }

    const { error: updateError } = await supabaseAdmin
      .from("reservations")
      .update({ status: "cancelled" })
      .eq("id", existing.id)
      .in("status", ["pending", "accepted"]);

    if (updateError) {
      console.error("Erreur lors de l'annulation :", updateError);
      throw new Error("Erreur lors de l'annulation. Merci de réessayer.");
    }

    return { ok: true };
  });

/** Client : demande d'annulation + remboursement, gratuite. */
export const requestRefund = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    z
      .object({
        reference: z.string().trim().min(4).max(20),
        email: z.string().trim().email().max(255),
        holder: z.string().trim().min(2).max(120),
        iban: z.string().trim().min(10).max(40),
        bic: z.string().trim().min(6).max(15),
      })
      .parse(data),
  )
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const reference = data.reference.toUpperCase();
    const email = data.email.trim().toLowerCase();

    const { data: existing, error } = await supabaseAdmin
      .from("reservations")
      .select("id, status, guest_email")
      .eq("reference", reference)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (
      !existing ||
      String(existing.guest_email ?? "")
        .trim()
        .toLowerCase() !== email
    ) {
      throw new Error("Dossier introuvable.");
    }
    if (["refund_pending", "refunded"].includes(existing.status)) {
      throw new Error("Une demande de remboursement est déjà enregistrée.");
    }

    const { error: updateError } = await supabaseAdmin
      .from("reservations")
      .update({
        status: "refund_pending",
        refund_holder: data.holder,
        refund_iban: data.iban.replace(/\s+/g, "").toUpperCase(),
        refund_bic: data.bic.toUpperCase(),
        refund_requested_at: new Date().toISOString(),
      })
      .eq("id", existing.id);
    if (updateError) throw new Error(updateError.message);
    return { ok: true };
  });

/** Admin : changer le statut d'une réservation. */
export const updateReservationStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) =>
    z
      .object({
        id: z.string().uuid(),
        status: z.enum([
          "pending",
          "accepted",
          "confirmed",
          "unfulfilled",
          "expired",
          "cancelled",
          "refund_pending",
          "refunded",
          "refund_rejected",
        ]),
      })
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    // 0️⃣ Verify admin role
    const { data: userData, error: userError } = await context.supabase.auth.getUser();
    if (userError) throw new Error(userError.message);
    const userId = userData?.user?.id;
    if (!userId) throw new Error("Accès refusé");
    const { data: roleRes, error: roleError } = await context.supabase.rpc("has_role", { _role: "admin", _user_id: userId });
    if (roleError) throw new Error(roleError.message);
    if (!roleRes) throw new Error("Accès refusé");

    const { data: current, error: readError } = await context.supabase
      .from("reservations")
      .select("amount_due_now, amount_paid")
      .eq("id", data.id)
      .maybeSingle();
    if (readError) throw new Error(readError.message);

    const patch: {
      status: string;
      accepted_at?: string | null;
      confirmed_at?: string | null;
      amount_paid?: number;
      refund_processed_at?: string;
    } = { status: data.status };
    if (data.status === "accepted") {
      patch.accepted_at = new Date().toISOString();
    }
    if (data.status === "pending" || data.status === "accepted") {
      patch.confirmed_at = null;
    }
    if (data.status === "confirmed") {
      patch.confirmed_at = new Date().toISOString();
      patch.amount_paid = Number(current?.amount_due_now ?? 0);
    }
    if (data.status === "refunded" || data.status === "refund_rejected") {
      patch.refund_processed_at = new Date().toISOString();
    }
    const { error } = await context.supabase.from("reservations").update(patch).eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

/** Admin : enregistrer un paiement complémentaire (solde). */
export const markBalancePaid = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => z.object({ id: z.string().uuid() }).parse(data))
  .handler(async ({ data, context }) => {
    const { data: current, error: readError } = await context.supabase
      .from("reservations")
      .select("total_amount, deposit, payment_option")
      .eq("id", data.id)
      .maybeSingle();
    if (readError) throw new Error(readError.message);
    if (!current) throw new Error("Dossier introuvable.");

    const commitment = computeCommitment(
      String(current.payment_option),
      Number(current.total_amount),
      Number(current.deposit),
    );
    const { error } = await context.supabase
      .from("reservations")
      .update({ amount_paid: commitment, status: "confirmed" })
      .eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

/** Admin : supprimer définitivement une demande non aboutie. */
export const deleteReservation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => z.object({ id: z.string().uuid() }).parse(data))
  .handler(async ({ data, context }) => {
    // Sécurité : on ne peut supprimer que les demandes non abouties
    const DELETABLE_STATUSES = ["unfulfilled", "expired", "cancelled"];
    const { data: current, error: readError } = await context.supabase
      .from("reservations")
      .select("id, status, reference")
      .eq("id", data.id)
      .maybeSingle();
    if (readError) throw new Error(readError.message);
    if (!current) throw new Error("Dossier introuvable.");
    if (!DELETABLE_STATUSES.includes(current.status)) {
      throw new Error(
        `Impossible de supprimer une réservation avec le statut "${current.status}". Seules les demandes non abouties, expirées ou annulées peuvent être supprimées.`,
      );
    }
    const { error } = await context.supabase
      .from("reservations")
      .delete()
      .eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true, reference: current.reference };
  });

/** Admin : bloquer les dates d'une réservation (nuit d'arrivée incluse, nuit de départ excluse). */
export const blockReservationDates = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) =>
    z.object({ id: z.string().uuid() }).parse(data)
  )
  .handler(async ({ data, context }) => {
    // 0️⃣ Verify admin role
    const { data: userData, error: userError } = await context.supabase.auth.getUser();
    if (userError) throw new Error(userError.message);
    const userId = userData?.user?.id;
    if (!userId) throw new Error("Accès refusé");
    const { data: roleRes, error: roleError } = await context.supabase.rpc("has_role", {
      _role: "admin",
      _user_id: userId,
    });
    if (roleError) throw new Error(roleError.message);
    if (!roleRes) throw new Error("Accès refusé");

    // 1️⃣ Fetch reservation details
    const { data: reservation, error: fetchError } = await context.supabase
      .from("reservations")
      .select("check_in, check_out, villa_id, reference")
      .eq("id", data.id)
      .single();
    if (fetchError) throw new Error(fetchError.message);
    if (!reservation) throw new Error("Réservation introuvable.");

    // 2️⃣ Compute dates to block (arrival inclusive, departure exclusive)
    const dates = eachDate(reservation.check_in, reservation.check_out);
    if (dates.length === 0) return { ok: true };

    // 3️⃣ Remove any manual overrides for these dates
    const { error: deleteOverridesError } = await context.supabase
      .from("date_overrides")
      .delete()
      .in("date", dates)
      .eq("villa_id", reservation.villa_id);
    // Ignore missing table error
    if (deleteOverridesError && !deleteOverridesError.message.includes("relation \"date_overrides\" does not exist")) {
      throw new Error(deleteOverridesError.message);
    }

    // 4️⃣ Prepare insert payloads
    const inserts = dates.map((d) => ({
      date: d,
      villa_id: reservation.villa_id,
      reason: `Réservation ${reservation.reference}`,
    }));

    // 5️⃣ Upsert blocked dates (ignore duplicates)
    const { error: insertError } = await context.supabase
      .from("blocked_dates")
      .upsert(inserts, { onConflict: "villa_id,date", ignoreDuplicates: true });
    if (insertError) throw new Error(insertError.message);

    // 6️⃣ Return success (UI will display "Dates bloquées ✓")
    return { ok: true };
  });

