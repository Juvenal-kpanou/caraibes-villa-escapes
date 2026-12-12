import { useMemo, useState, useRef } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { SiteLayout } from "@/components/site/SiteLayout";
import { Reveal } from "@/components/site/Reveal";
import { AvailabilityCalendar } from "@/components/site/AvailabilityCalendar";
import { createReservation } from "@/lib/reservations.functions";
import {
  ReservationVoucher,
  downloadReservationVoucher,
  type VoucherReservation,
} from "@/components/site/ReservationVoucher";
import {
  BALANCE_NOTICE,
  PAYMENT_OPTIONS,
  SCHEDULE_LABEL,
  SITE_NAME,
  WHATSAPP_DISPLAY,
  WHATSAPP_LINK,
  computeBalance,
  computeBreakdown,
  computeCommitment,
  computeDueNow,
  computeVillaNightlyPrice,
  getVillaStandardCapacity,
  optimizeImageUrl,
  requiresDeposit,
  type PaymentOption,
} from "@/lib/site";
import {
  amenityIcon,
  bankSettingsQuery,
  formatDateFr,
  formatEUR,
  nightsBetween,
  unavailableDatesQuery,
  villaQuery,
} from "@/lib/villas";

export const Route = createFileRoute("/villas/$villaId")({
  loader: ({ context, params }) => context.queryClient.ensureQueryData(villaQuery(params.villaId)),
  head: ({ loaderData }) => {
    const villa = loaderData ?? null;
    const title = villa
      ? `${villa.name}, ${villa.location} — ${SITE_NAME}`
      : `Villa introuvable — ${SITE_NAME}`;
    const nightlyPrice = villa ? computeVillaNightlyPrice(villa) : 0;
    const description = villa
      ? `${villa.name} à ${villa.location} : ${villa.bedrooms} chambres, jusqu'à ${villa.capacity} personnes, à partir de ${formatEUR(nightlyPrice)} la nuit (${villa.price_per_person} € / pers. / nuit).`
      : "Cette villa n'est plus disponible à la réservation.";
    const meta = [
      { title },
      { name: "description", content: description },
      { property: "og:title", content: title },
      { property: "og:description", content: description },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ];
    if (!villa) meta.push({ name: "robots", content: "noindex" });
    const cover = villa?.images?.[0];
    if (cover && cover.startsWith("https://")) {
      meta.push({ property: "og:image", content: cover });
      meta.push({ name: "twitter:image", content: cover });
    }
    return { meta };
  },
  component: VillaDetailPage,
});

function isValidInternationalPhone(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 30) return false;
  if (!/^\+?[0-9\s.\-()]+$/.test(trimmed)) return false;
  const digits = trimmed.replace(/\D/g, "");
  return digits.length >= 8 && digits.length <= 15;
}

function VillaDetailPage() {
  const { villaId } = Route.useParams();
  const { data: villa } = useSuspenseQuery(villaQuery(villaId));
  const { data: unavailable = [] } = useQuery(unavailableDatesQuery(villaId));
  const { data: bank } = useQuery(bankSettingsQuery());

  const [currentSlide, setCurrentSlide] = useState(0);
  const touchStartX = useRef<number | null>(null);

  const images = Array.isArray(villa?.images) && villa.images.length > 0 ? villa.images : [];

  function prevSlide(e?: React.MouseEvent) {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    if (!images.length) return;
    setCurrentSlide((prev) => (prev > 0 ? prev - 1 : images.length - 1));
  }

  function nextSlide(e?: React.MouseEvent) {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    if (!images.length) return;
    setCurrentSlide((prev) => (prev < images.length - 1 ? prev + 1 : 0));
  }

  function handleTouchStart(e: React.TouchEvent) {
    if (e.touches[0]) {
      touchStartX.current = e.touches[0].clientX;
    }
  }

  function handleTouchEnd(e: React.TouchEvent) {
    if (touchStartX.current === null || !images.length || !e.changedTouches[0]) return;
    const touchEndX = e.changedTouches[0].clientX;
    const diff = touchStartX.current - touchEndX;

    if (Math.abs(diff) > 40) {
      if (diff > 0) {
        nextSlide();
      } else {
        prevSlide();
      }
    }
    touchStartX.current = null;
  }

  const [range, setRange] = useState<{ checkIn: string | null; checkOut: string | null }>({
    checkIn: null,
    checkOut: null,
  });
  const [form, setForm] = useState(() => ({
    name: "",
    email: "",
    phone: "",
    address: "",
    guests: villa ? Math.min(2, Math.max(1, villa.capacity)) : 2,
    children: 0,
  }));
  const [guestsInput, setGuestsInput] = useState<string | null>(null);
  const [childrenInput, setChildrenInput] = useState<string | null>(null);
  const [paymentOption, setPaymentOption] = useState<PaymentOption>("full_with_deposit");
  const [reference, setReference] = useState<string | null>(null);
  const [voucher, setVoucher] = useState<VoucherReservation | null>(null);
  const [copiedRef, setCopiedRef] = useState(false);
  const [phoneTouched, setPhoneTouched] = useState(false);
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [termsError, setTermsError] = useState(false);
  const phoneInvalid = phoneTouched && !isValidInternationalPhone(form.phone);

  async function handleCopyReference() {
    if (!reference) return;
    try {
      await navigator.clipboard.writeText(reference);
      setCopiedRef(true);
      toast.success("Référence copiée !");
      setTimeout(() => setCopiedRef(false), 2500);
    } catch {
      toast.error("Impossible de copier automatiquement. Copiez la référence manuellement.");
    }
  }

  const send = useServerFn(createReservation);
  const mutation = useMutation({
    mutationFn: send,
    onSuccess: (res: { reference: string; reservation?: unknown }) => {
      setReference(res.reference);
      if (res.reservation) {
        setVoucher(
          res.reservation as React.ComponentProps<typeof ReservationVoucher>["reservation"],
        );
      }
      toast.success("Demande envoyée !");
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const nights = useMemo(() => {
    if (!range.checkIn || !range.checkOut) return 0;
    return nightsBetween(
      new Date(`${range.checkIn}T12:00:00`),
      new Date(`${range.checkOut}T12:00:00`),
    );
  }, [range]);

  if (!villa || !villa.is_active) {
    return (
      <SiteLayout>
        <div className="mx-auto flex min-h-[60vh] w-full max-w-6xl flex-col items-center justify-center px-4 text-center">
          <h1 className="font-display text-3xl md:text-4xl">Villa introuvable</h1>
          <p className="mt-3 max-w-md text-muted-foreground">
            Cette villa n'est plus proposée à la location.
          </p>
          <Link
            to="/villas"
            className="gradient-lagoon mt-6 rounded-full px-6 py-3 text-sm font-semibold text-primary-foreground shadow-soft"
          >
            Voir toutes les villas
          </Link>
        </div>
      </SiteLayout>
    );
  }

  const maxAdults = Math.max(1, villa.capacity - form.children);
  const maxChildren = Math.max(0, villa.capacity - form.guests);
  const breakdown = computeBreakdown(
    Number(villa.price_per_person),
    form.guests,
    nights,
    villa.pricing_threshold,
    villa.capacity,
    Number(villa.cleaning_fee ?? 0),
  );
  const total = breakdown.total;
  const dueNow = computeDueNow(paymentOption, total, Number(villa.deposit));
  const commitment = computeCommitment(paymentOption, total, Number(villa.deposit));

  return (
    <SiteLayout>
      <div className="w-full max-w-full min-w-0">
        <section className="mx-auto w-full max-w-6xl px-4 py-10 md:py-14 min-w-0">
          <Link
            to="/villas"
            className="inline-flex min-h-[44px] items-center text-sm text-muted-foreground transition-colors hover:text-primary"
          >
            <i className="fa-solid fa-arrow-left mr-2" aria-hidden="true" />
            Retour aux villas
          </Link>

          <Reveal className="min-w-0 w-full max-w-full">
            <p className="mt-6 text-xs uppercase tracking-[0.24em] font-semibold text-primary break-words [overflow-wrap:anywhere] min-w-0">
              <i className="fa-solid fa-location-dot mr-1.5" aria-hidden="true" />
              {villa.location}, Guadeloupe
            </p>
            <h1 className="mt-2 font-display text-3xl sm:text-4xl md:text-5xl [overflow-wrap:anywhere] break-words min-w-0">{villa.name}</h1>
          </Reveal>

          {/* Carrousel Multi-Photos Fiche Client */}
          <div className="mt-6 space-y-3 w-full max-w-full min-w-0">
            <div
              className="group relative aspect-[16/10] w-full overflow-hidden rounded-3xl bg-muted shadow-soft md:aspect-[16/9] touch-pan-y"
              onTouchStart={handleTouchStart}
              onTouchEnd={handleTouchEnd}
            >
              {images.length > 0 ? (
                <div
                  className="flex size-full transition-transform duration-500 ease-out"
                  style={{ transform: `translateX(-${currentSlide * 100}%)` }}
                >
                  {images.map((img, i) => (
                    <div key={`${img.slice(0, 30)}-${i}`} className="size-full shrink-0">
                      <img
                        src={optimizeImageUrl(img, 1200, 75)}
                        alt={`Villa ${villa.name} à ${villa.location} — photo ${i + 1}`}
                        loading={i === 0 ? "eager" : "lazy"}
                        decoding="async"
                        fetchPriority={i === 0 ? "high" : "auto"}
                        className="size-full object-cover"
                        width={1200}
                        height={750}
                      />
                    </div>
                  ))}
                </div>
              ) : (
                <div className="flex size-full items-center justify-center text-muted-foreground">
                  <i className="fa-solid fa-image text-4xl" aria-hidden="true" />
                </div>
              )}

              {/* Badge Disponibilité & Piscine */}
              <div className="pointer-events-none absolute left-4 top-4 z-10 flex flex-wrap gap-2">
                <span className="rounded-full bg-emerald-600/90 backdrop-blur-md px-3.5 py-1.5 text-xs font-semibold text-white shadow-soft">
                  <i className="fa-solid fa-circle-check mr-1.5" aria-hidden="true" />
                  Disponible à la réservation
                </span>
                {villa.has_pool && (
                  <span className="rounded-full bg-cyan-600/90 backdrop-blur-md px-3.5 py-1.5 text-xs font-semibold text-white shadow-soft">
                    <i className="fa-solid fa-water-pool mr-1.5" aria-hidden="true" />
                    Piscine privée
                  </span>
                )}
              </div>

              {/* Compteur de position (ex: 1 / 5) */}
              {images.length > 1 && (
                <span className="pointer-events-none absolute right-4 top-4 z-10 rounded-full bg-black/70 px-3 py-1.5 text-xs font-semibold text-white backdrop-blur-md shadow-soft">
                  {currentSlide + 1} / {images.length}
                </span>
              )}

              {/* Flèches de navigation Précédent / Suivant (toujours claires et cliquables) */}
              {images.length > 1 && (
                <>
                  <button
                    type="button"
                    onClick={prevSlide}
                    aria-label="Photo précédente"
                    className="absolute left-3 top-1/2 z-30 flex size-11 -translate-y-1/2 items-center justify-center rounded-full bg-background/90 text-foreground shadow-lift transition-all hover:bg-background hover:scale-110 active:scale-95 cursor-pointer"
                  >
                    <i className="fa-solid fa-chevron-left text-sm" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={nextSlide}
                    aria-label="Photo suivante"
                    className="absolute right-3 top-1/2 z-30 flex size-11 -translate-y-1/2 items-center justify-center rounded-full bg-background/90 text-foreground shadow-lift transition-all hover:bg-background hover:scale-110 active:scale-95 cursor-pointer"
                  >
                    <i className="fa-solid fa-chevron-right text-sm" aria-hidden="true" />
                  </button>
                </>
              )}

              {/* Puces indicatrices au bas de l'image */}
              {images.length > 1 && (
                <div className="pointer-events-none absolute bottom-4 left-1/2 z-20 flex -translate-x-1/2 items-center gap-1.5">
                  {images.map((_, i) => (
                    <span
                      key={i}
                      className={`rounded-full transition-all duration-300 ${i === currentSlide
                        ? "h-2 w-5 bg-white shadow-soft"
                        : "h-1.5 w-1.5 bg-white/60"
                        }`}
                    />
                  ))}
                </div>
              )}
            </div>

            {/* Bande de vignettes pour sélection directe de photo */}
            {images.length > 1 && (
              <div className="flex w-full max-w-full min-w-0 gap-2.5 overflow-x-auto pb-1 pt-1 scrollbar-none">
                {images.map((img, i) => (
                  <button
                    key={`${img.slice(0, 30)}-thumb-${i}`}
                    type="button"
                    onClick={() => setCurrentSlide(i)}
                    aria-label={`Afficher la photo ${i + 1}`}
                    className={`relative aspect-[4/3] h-16 shrink-0 overflow-hidden rounded-xl border-2 transition-all cursor-pointer ${i === currentSlide
                      ? "border-primary ring-2 ring-primary/30"
                      : "border-transparent opacity-70 hover:opacity-100"
                      }`}
                  >
                    <img
                      src={optimizeImageUrl(img, 200, 70)}
                      alt=""
                      loading="lazy"
                      decoding="async"
                      className="size-full object-cover"
                    />
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="mt-10 grid grid-cols-1 gap-10 lg:grid-cols-[1.6fr_1fr] w-full max-w-full min-w-0">
            <div className="space-y-10 w-full max-w-full min-w-0">
              <div className="flex flex-wrap gap-5 text-sm text-muted-foreground min-w-0">
                <span>
                  <i className="fa-solid fa-users mr-1.5 text-primary" aria-hidden="true" />
                  {villa.capacity} personnes
                </span>
                <span>
                  <i className="fa-solid fa-bed mr-1.5 text-primary" aria-hidden="true" />
                  {villa.bedrooms} chambres
                </span>
                <span>
                  <i className="fa-solid fa-shower mr-1.5 text-primary" aria-hidden="true" />
                  {villa.bathrooms} salles de bain
                </span>
                <span>
                  <i className="fa-solid fa-mattress-pillow mr-1.5 text-primary" aria-hidden="true" />
                  {villa.beds} lits
                </span>
                <span>
                  <i className="fa-solid fa-water-ladder mr-1.5 text-primary" aria-hidden="true" />
                  {villa.has_pool ? "Piscine" : "Sans piscine"}
                </span>
                <span>
                  <i
                    className="fa-solid fa-champagne-glasses mr-1.5 text-primary"
                    aria-hidden="true"
                  />
                  {villa.parties_allowed ? "Fêtes autorisées" : "Fêtes non autorisées"}
                </span>
              </div>

              <p className="rounded-2xl bg-secondary/50 px-4 py-3 text-sm break-words [overflow-wrap:anywhere] min-w-0">
                <i className="fa-regular fa-clock mr-2 text-primary" aria-hidden="true" />
                {SCHEDULE_LABEL}
              </p>

              <div className="min-w-0 w-full max-w-full">
                <h2 className="font-display text-2xl">La villa</h2>
                <p className="mt-3 whitespace-pre-line leading-relaxed text-muted-foreground break-words [overflow-wrap:anywhere] min-w-0">
                  {villa.description}
                </p>
              </div>

              {villa.amenities.length > 0 && (
                <div className="min-w-0 w-full max-w-full">
                  <h2 className="font-display text-2xl">Équipements</h2>
                  <ul className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 min-w-0">
                    {villa.amenities.map((a) => (
                      <li
                        key={a}
                        className="flex items-center gap-3 rounded-2xl border border-border bg-card px-4 py-3 min-w-0"
                      >
                        <i className={`${amenityIcon(a)} shrink-0 text-primary`} aria-hidden="true" />
                        <span className="text-sm capitalize min-w-0 break-words [overflow-wrap:anywhere]">{a}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="min-w-0 w-full max-w-full">
                <h2 className="font-display text-2xl">Disponibilités</h2>
                <p className="mt-2 text-sm text-muted-foreground">
                  Sélectionnez votre date d'arrivée puis votre date de départ.
                </p>
                <div className="mt-4 w-full max-w-md min-w-0">
                  <AvailabilityCalendar
                    unavailable={unavailable}
                    checkIn={range.checkIn}
                    checkOut={range.checkOut}
                    onSelect={setRange}
                  />
                </div>
              </div>
            </div>

            <aside className="h-fit lg:sticky lg:top-24 w-full max-w-full min-w-0">
              <div className="rounded-3xl border border-border bg-card p-4 sm:p-6 shadow-soft w-full max-w-full min-w-0">
                {reference ? (
                  (() => {
                    const activeVoucher: VoucherReservation = voucher ?? {
                      reference,
                      guest_name: form.name.trim(),
                      guest_email: form.email.trim(),
                      guest_phone: form.phone.trim(),
                      guest_address: form.address.trim() || null,
                      guests: form.guests,
                      children: form.children,
                      check_in: range.checkIn ?? "",
                      check_out: range.checkOut ?? "",
                      nights,
                      price_per_person: Number(villa.price_per_person),
                      cleaning_fee: Number(villa.cleaning_fee ?? 0),
                      deposit: Number(villa.deposit),
                      total_amount: total,
                      amount_due_now: dueNow,
                      amount_paid: 0,
                      payment_option: paymentOption,
                      status: "pending",
                      standard_amount: breakdown.standardAmount,
                      surcharge_amount: breakdown.surchargeAmount,
                      pricing_threshold_used: villa.pricing_threshold ?? null,
                      villas: {
                        name: villa.name,
                        location: villa.location,
                        capacity: villa.capacity,
                        pricing_threshold: villa.pricing_threshold ?? null,
                      },
                    };
                    const successBalance = computeBalance(activeVoucher);
                    const childrenCount = Number(activeVoucher.children ?? 0);
                    const whatsappMessage = `Bonjour, voici le justificatif de ma demande de réservation ${reference}.`;
                    const whatsappHref = `${WHATSAPP_LINK}?text=${encodeURIComponent(whatsappMessage)}`;

                    return (
                      <div className="space-y-4 text-sm min-w-0">
                        {/* 1. Titre, référence et bouton Copier */}
                        <div className="text-center space-y-2">
                          <i
                            className="fa-solid fa-circle-check text-3xl text-palm"
                            aria-hidden="true"
                          />
                          <h2 className="font-display text-2xl">Votre demande est enregistrée</h2>
                          <p className="text-muted-foreground">Votre référence de dossier :</p>
                          <p className="font-display text-2xl tracking-wider text-primary break-all">
                            {reference}
                          </p>
                          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                            <button
                              type="button"
                              onClick={handleCopyReference}
                              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-full border border-border bg-background px-4 py-2.5 text-xs font-semibold text-foreground transition-colors hover:bg-secondary cursor-pointer"
                            >
                              <i
                                className={copiedRef ? "fa-solid fa-check text-palm" : "fa-regular fa-copy text-primary"}
                                aria-hidden="true"
                              />
                              {copiedRef ? "Référence copiée ✓" : "Copier la référence"}
                            </button>
                            {/* 2. Bouton Télécharger mon justificatif */}
                            <button
                              type="button"
                              onClick={() => downloadReservationVoucher(activeVoucher, "demande", bank)}
                              className="gradient-lagoon inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-full px-4 py-2.5 text-xs font-semibold text-primary-foreground shadow-soft transition-opacity hover:brightness-110 cursor-pointer"
                            >
                              <i className="fa-solid fa-download" aria-hidden="true" />
                              Télécharger mon justificatif
                            </button>
                          </div>
                        </div>

                        {/* 3. Bloc Étape suivante : envoyez votre justificatif sur WhatsApp */}
                        <div className="rounded-2xl border border-emerald-500/35 bg-emerald-500/10 p-4 space-y-2.5 min-w-0">
                          <p className="font-semibold text-foreground">
                            <i
                              className="fa-brands fa-whatsapp mr-2 text-emerald-600"
                              aria-hidden="true"
                            />
                            Étape suivante : envoyez votre justificatif sur WhatsApp
                          </p>
                          <p className="text-xs text-muted-foreground leading-relaxed">
                            Téléchargez votre justificatif puis envoyez-le (capture d&apos;écran ou
                            fichier) au{" "}
                            <strong className="text-foreground">{WHATSAPP_DISPLAY}</strong> en
                            indiquant votre référence.
                          </p>
                          <a
                            href={whatsappHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full bg-[#25D366] px-5 py-2.5 text-center text-xs font-semibold text-white shadow-soft transition-all hover:brightness-105"
                          >
                            <i className="fa-brands fa-whatsapp text-base" aria-hidden="true" />
                            Envoyer mon justificatif sur WhatsApp
                          </a>
                          <p className="text-[11px] text-muted-foreground">
                            <i className="fa-solid fa-paperclip mr-1" aria-hidden="true" />
                            Important : pensez à joindre vous-même le fichier téléchargé ou la
                            capture d&apos;écran directement dans la conversation WhatsApp.
                          </p>
                        </div>

                        {/* 4. Liste des étapes suivantes */}
                        <div className="rounded-2xl border border-border bg-secondary/30 p-4 space-y-2">
                          <p className="font-semibold">Comment se déroule la suite ?</p>
                          <ol className="list-decimal space-y-1.5 pl-4 text-xs text-muted-foreground">
                            <li>Votre demande est examinée et validée par notre équipe.</li>
                            <li>
                              Vous faites le virement vers les coordonnées indiquées, avec la
                              référence <strong className="text-foreground">{reference}</strong> dans
                              le motif.
                            </li>
                            <li>
                              Vous envoyez le reçu du virement sur WhatsApp au{" "}
                              <strong className="text-foreground">{WHATSAPP_DISPLAY}</strong>.
                            </li>
                            <li>
                              Vous suivez votre réservation sur la page{" "}
                              <Link
                                to="/ma-reservation"
                                className="font-semibold text-primary underline underline-offset-2"
                              >
                                Suivre ma réservation
                              </Link>{" "}
                              avec votre référence et votre e-mail.
                            </li>
                          </ol>
                        </div>

                        {/* 5. Rappel montants, solde, voyageurs et coordonnées bancaires */}
                        <div className="rounded-2xl bg-secondary/50 p-4 space-y-2 text-xs">
                          <p className="font-semibold text-sm text-foreground">
                            Rappel de votre demande
                          </p>
                          <div className="flex justify-between gap-2 flex-wrap">
                            <span className="text-muted-foreground">Voyageurs</span>
                            <span className="font-semibold text-right">
                              Adultes : {activeVoucher.guests}, enfants : {childrenCount} (gratuits)
                            </span>
                          </div>
                          <div className="flex justify-between gap-2 flex-wrap">
                            <span className="text-muted-foreground">Montant à régler maintenant</span>
                            <span className="font-semibold text-primary">
                              {formatEUR(successBalance.dueNow)}
                            </span>
                          </div>
                          {successBalance.laterAmount > 0 ? (
                            <div className="rounded-xl border border-amber-400/40 bg-amber-50/60 dark:bg-amber-900/10 p-2.5 space-y-1">
                              <div className="flex justify-between gap-2 flex-wrap font-semibold text-foreground">
                                <span>Solde restant</span>
                                <span>{formatEUR(successBalance.laterAmount)}</span>
                              </div>
                              {successBalance.immediate ? (
                                <p className="text-amber-800 font-medium">
                                  À régler immédiatement (arrivée proche).
                                </p>
                              ) : successBalance.dueDate ? (
                                <p className="text-muted-foreground">
                                  Date limite :{" "}
                                  <strong className="text-foreground">
                                    {formatDateFr(successBalance.dueDate)}
                                  </strong>{" "}
                                  (48 h avant l&apos;arrivée).
                                </p>
                              ) : null}
                              <p className="text-muted-foreground italic">{BALANCE_NOTICE}</p>
                            </div>
                          ) : (
                            <div className="flex justify-between gap-2 flex-wrap text-palm font-medium">
                              <span>Solde ultérieur</span>
                              <span>0 € (séjour réglé en totalité)</span>
                            </div>
                          )}
                          {bank && (
                            <div className="border-t border-border pt-2.5 mt-2 space-y-1 min-w-0">
                              <p className="font-semibold text-foreground">
                                Coordonnées bancaires pour le virement
                              </p>
                              <p className="text-muted-foreground break-words [overflow-wrap:anywhere]">
                                Titulaire :{" "}
                                <strong className="text-foreground">{bank.account_holder}</strong>
                              </p>
                              <p className="text-muted-foreground break-words [overflow-wrap:anywhere]">
                                Banque : <strong className="text-foreground">{bank.bank_name}</strong>
                              </p>
                              <p className="text-muted-foreground break-words [overflow-wrap:anywhere]">
                                IBAN : <strong className="text-foreground">{bank.iban}</strong>
                              </p>
                              <p className="text-muted-foreground break-words [overflow-wrap:anywhere]">
                                BIC : <strong className="text-foreground">{bank.bic}</strong>
                              </p>
                              <p className="pt-1 font-medium text-primary break-words [overflow-wrap:anywhere]">
                                Motif du virement obligatoire : <strong>{reference}</strong>
                              </p>
                            </div>
                          )}
                        </div>

                        {/* Justificatif provisoire complet */}
                        <ReservationVoucher reservation={activeVoucher} kind="demande" />

                        <Link
                          to="/ma-reservation"
                          className="gradient-lagoon flex min-h-[44px] w-full items-center justify-center rounded-full px-6 py-3 text-center text-sm font-semibold text-primary-foreground shadow-soft"
                        >
                          Suivre ma réservation
                        </Link>
                      </div>
                    );
                  })()
                ) : (
                  <form
                    className="space-y-4"
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!range.checkIn || !range.checkOut || nights < 1) {
                        toast.error(
                          "Veuillez choisir vos dates d'arrivée et de départ dans le calendrier.",
                        );
                        return;
                      }
                      if (!form.name.trim()) {
                        toast.error("Veuillez remplir votre nom et prénom.");
                        return;
                      }
                      if (!form.email.trim() || !/.+@.+\..+/.test(form.email)) {
                        toast.error("Veuillez indiquer une adresse e-mail valide.");
                        return;
                      }
                      if (!isValidInternationalPhone(form.phone)) {
                        setPhoneTouched(true);
                        toast.error(
                          "Entrez un numéro valide au format international, ex. +590 690 12 34 56",
                        );
                        return;
                      }
                      if (!form.address.trim()) {
                        toast.error("Veuillez indiquer votre adresse du domicile.");
                        return;
                      }
                      if (form.guests < 1 || form.children < 0 || form.guests + form.children > villa.capacity) {
                        toast.error(
                          `Cette villa accueille au maximum ${villa.capacity} personnes (adultes et enfants compris).`,
                        );
                        return;
                      }
                      if (!acceptedTerms) {
                        setTermsError(true);
                        toast.error(
                          "Veuillez accepter les conditions de réservation pour envoyer votre demande.",
                        );
                        return;
                      }

                      mutation.mutate({
                        data: {
                          villaId: villa.id,
                          guestName: form.name.trim(),
                          guestEmail: form.email.trim(),
                          guestPhone: form.phone.trim(),
                          guestAddress: form.address.trim(),
                          guests: form.guests,
                          children: form.children,
                          checkIn: range.checkIn,
                          checkOut: range.checkOut,
                          paymentOption,
                        },
                      });
                    }}
                  >
                    <div>
                      <p className="font-display text-2xl">
                        {formatEUR(computeVillaNightlyPrice(villa))}
                        <span className="text-sm font-normal text-muted-foreground"> / nuit</span>
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {formatEUR(villa.price_per_person)} / adulte / nuit (base{" "}
                        {getVillaStandardCapacity(villa)} adultes)
                        {villa.pricing_threshold && villa.pricing_threshold > 0
                          ? ` · majoration +15 % au-delà de ${villa.pricing_threshold} adultes · enfants gratuits`
                          : " · enfants gratuits"}
                      </p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        Caution {formatEUR(villa.deposit)} · {SCHEDULE_LABEL}
                      </p>
                    </div>

                    <div className="space-y-2">
                      <p className="text-sm font-semibold">Votre formule de paiement</p>
                      {PAYMENT_OPTIONS.map((opt) => {
                        const active = opt.key === paymentOption;
                        return (
                          <button
                            key={opt.key}
                            type="button"
                            onClick={() => setPaymentOption(opt.key)}
                            className={`flex min-h-[44px] w-full items-start gap-3 rounded-2xl border p-3 text-left text-sm transition-all duration-300 min-w-0 ${active
                              ? "border-primary bg-primary/5 shadow-soft"
                              : "border-border hover:border-primary/50"
                              }`}
                          >
                            <i className={`${opt.icon} mt-0.5 shrink-0 text-primary`} aria-hidden="true" />
                            <span className="min-w-0 flex-1 break-words">
                              <span className="block font-semibold">{opt.label}</span>
                              <span className="block text-xs text-muted-foreground">
                                {opt.description}
                              </span>
                            </span>
                            {active && (
                              <i
                                className="fa-solid fa-circle-check ml-auto shrink-0 text-primary"
                                aria-hidden="true"
                              />
                            )}
                          </button>
                        );
                      })}
                    </div>

                    <div className="rounded-2xl bg-secondary/50 p-4 text-sm">
                      {nights > 0 ? (
                        <>
                          <p>
                            Du {formatDateFr(range.checkIn!)} au {formatDateFr(range.checkOut!)}
                          </p>
                          {breakdown.hasSurcharge ? (
                            <div className="mt-2 space-y-1 text-xs text-muted-foreground border-b border-border/50 pb-2">
                              <div className="flex justify-between gap-2">
                                <span>
                                  {breakdown.standardGuests} adulte
                                  {breakdown.standardGuests > 1 ? "s" : ""} × {nights} nuit
                                  {nights > 1 ? "s" : ""} ×{" "}
                                  {formatEUR(breakdown.standardPricePerPerson)}
                                </span>
                                <span>{formatEUR(breakdown.standardAmount)}</span>
                              </div>
                              <div className="flex justify-between gap-2 text-amber-800 font-medium">
                                <span>
                                  + {breakdown.surchargedGuests} adulte
                                  {breakdown.surchargedGuests > 1 ? "s" : ""} × {nights} nuit
                                  {nights > 1 ? "s" : ""} ×{" "}
                                  {formatEUR(breakdown.surchargedPricePerPerson)} (+15 %)
                                </span>
                                <span>{formatEUR(breakdown.surchargeAmount)}</span>
                              </div>
                            </div>
                          ) : (
                            <p className="mt-2 flex justify-between gap-2 text-muted-foreground">
                              <span>
                                {form.guests} adulte{form.guests > 1 ? "s" : ""} × {nights} nuit
                                {nights > 1 ? "s" : ""} × {formatEUR(villa.price_per_person)}
                              </span>
                              <span>{formatEUR(breakdown.standardAmount)}</span>
                            </p>
                          )}
                          {form.children > 0 && (
                            <p className="mt-2 flex justify-between gap-2 text-muted-foreground">
                              <span>Enfants (gratuits) : {form.children}</span>
                              <span>{formatEUR(0)}</span>
                            </p>
                          )}
                          <p className="mt-2 flex justify-between gap-2 text-muted-foreground">
                            <span>Frais de ménage</span>
                            <span>{formatEUR(breakdown.cleaningFee)}</span>
                          </p>
                          <p className="flex justify-between gap-2 font-semibold text-foreground border-t border-border pt-1.5 mt-1">
                            <span>Total séjour</span>
                            <span>{formatEUR(total)}</span>
                          </p>
                          <p className="mt-2 flex justify-between text-muted-foreground">
                            <span>Caution</span>
                            <span>
                              {requiresDeposit(paymentOption)
                                ? formatEUR(villa.deposit)
                                : "sur place"}
                            </span>
                          </p>
                          <p className="mt-2 flex justify-between border-t border-border pt-2 font-semibold">
                            <span>À régler maintenant</span>
                            <span className="text-primary">{formatEUR(dueNow)}</span>
                          </p>
                          <p className="mt-1 flex justify-between text-xs text-muted-foreground">
                            <span>Engagement total</span>
                            <span>{formatEUR(commitment)}</span>
                          </p>
                        </>
                      ) : (
                        <p className="text-muted-foreground">
                          Choisissez vos dates dans le calendrier pour voir le total.
                        </p>
                      )}
                    </div>

                    <div className="space-y-3 min-w-0">
                      <label className="block space-y-1.5 text-sm min-w-0">
                        <span className="block text-xs font-medium text-muted-foreground">
                          Nom et Prénom
                        </span>
                        <input
                          required
                          placeholder="Nom et Prénom"
                          value={form.name}
                          onChange={(e) => setForm({ ...form, name: e.target.value })}
                          className="w-full min-h-[44px] rounded-2xl border border-border bg-background px-4 py-2.5 text-sm outline-none transition focus:border-primary"
                        />
                      </label>
                      <label className="block space-y-1.5 text-sm min-w-0">
                        <span className="block text-xs font-medium text-muted-foreground">
                          Adresse e‑mail
                        </span>
                        <input
                          required
                          type="email"
                          placeholder="votre@email.com"
                          value={form.email}
                          onChange={(e) => setForm({ ...form, email: e.target.value })}
                          className="w-full min-h-[44px] rounded-2xl border border-border bg-background px-4 py-2.5 text-sm outline-none transition focus:border-primary"
                        />
                      </label>
                      <label className="block space-y-1.5 text-sm min-w-0">
                        <span className="block text-xs font-medium text-muted-foreground">
                          Téléphone
                        </span>
                        <input
                          required
                          type="tel"
                          inputMode="tel"
                          placeholder="+590 690 12 34 56"
                          value={form.phone}
                          onChange={(e) => setForm({ ...form, phone: e.target.value })}
                          onBlur={() => setPhoneTouched(true)}
                          aria-invalid={phoneInvalid}
                          className={`w-full min-h-[44px] rounded-2xl border bg-background px-4 py-2.5 text-sm outline-none transition focus:border-primary ${phoneInvalid ? "border-destructive" : "border-border"
                            }`}
                        />
                        {phoneInvalid ? (
                          <span className="block text-xs font-medium text-destructive">
                            Entrez un numéro valide au format international, ex. +590 690 12 34 56
                          </span>
                        ) : (
                          <span className="block text-xs text-muted-foreground">
                            Format international, ex. +590 690 12 34 56
                          </span>
                        )}
                      </label>
                      <label className="block space-y-1.5 text-sm min-w-0">
                        <span className="block text-xs font-medium text-muted-foreground">
                          Adresse du domicile
                        </span>
                        <input
                          required
                          placeholder="Adresse complète"
                          value={form.address}
                          onChange={(e) => setForm({ ...form, address: e.target.value })}
                          className="w-full min-h-[44px] rounded-2xl border border-border bg-background px-4 py-2.5 text-sm outline-none transition focus:border-primary"
                        />
                      </label>
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 min-w-0">
                        <label className="block space-y-1.5 text-sm min-w-0">
                          <span className="block text-xs font-medium text-muted-foreground">
                            Adultes
                          </span>
                          <input
                            type="number"
                            min={1}
                            max={maxAdults}
                            value={guestsInput ?? String(form.guests)}
                            onChange={(e) => {
                              const raw = e.target.value;
                              if (raw === "") {
                                setGuestsInput("");
                                return;
                              }
                              const parsed = Math.floor(Number(raw));
                              if (Number.isNaN(parsed)) return;
                              const clamped = Math.max(1, Math.min(maxAdults, parsed));
                              setForm({ ...form, guests: clamped });
                              setGuestsInput(clamped !== parsed ? String(clamped) : raw);
                            }}
                            onBlur={() => setGuestsInput(null)}
                            className="w-full min-h-[44px] rounded-2xl border border-border bg-background px-4 py-2.5 text-sm font-semibold text-primary outline-none transition focus:border-primary"
                          />
                        </label>
                        <label className="block space-y-1.5 text-sm min-w-0">
                          <span className="block text-xs font-medium text-muted-foreground">
                            Enfants (gratuits)
                          </span>
                          <input
                            type="number"
                            min={0}
                            max={maxChildren}
                            value={childrenInput ?? String(form.children)}
                            onChange={(e) => {
                              const raw = e.target.value;
                              if (raw === "") {
                                setChildrenInput("");
                                return;
                              }
                              const parsed = Math.floor(Number(raw));
                              if (Number.isNaN(parsed)) return;
                              const clamped = Math.max(0, Math.min(maxChildren, parsed));
                              setForm({ ...form, children: clamped });
                              setChildrenInput(clamped !== parsed ? String(clamped) : raw);
                            }}
                            onBlur={() => setChildrenInput(null)}
                            className="w-full min-h-[44px] rounded-2xl border border-border bg-background px-4 py-2.5 text-sm font-semibold text-primary outline-none transition focus:border-primary"
                          />
                        </label>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Capacité maximale : {villa.capacity} personnes (adultes et enfants compris).
                      </p>
                    </div>

                    <div className="space-y-1.5 min-w-0">
                      <div className="flex items-start gap-2 rounded-2xl border border-border bg-card/60 px-3 py-2 min-w-0">
                        <label
                          htmlFor="accept-terms"
                          className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center cursor-pointer -ml-1.5"
                        >
                          <input
                            id="accept-terms"
                            type="checkbox"
                            checked={acceptedTerms}
                            onChange={(e) => {
                              setAcceptedTerms(e.target.checked);
                              if (e.target.checked) setTermsError(false);
                            }}
                            className="h-6 w-6 rounded border-input text-primary accent-primary cursor-pointer"
                          />
                        </label>
                        <p className="pt-2.5 text-xs sm:text-sm text-foreground/90 leading-relaxed break-words min-w-0">
                          <label htmlFor="accept-terms" className="cursor-pointer">
                            J'ai lu et j'accepte les{" "}
                          </label>
                          <a
                            href="/informations-legales#conditions-de-reservation"
                            target="_blank"
                            rel="noopener noreferrer"
                            className="font-medium text-primary underline hover:text-primary/80"
                          >
                            conditions de réservation
                          </a>
                          <label htmlFor="accept-terms" className="cursor-pointer">
                            {" "}et la{" "}
                          </label>
                          <a
                            href="/informations-legales#confidentialite"
                            target="_blank"
                            rel="noopener noreferrer"
                            className="font-medium text-primary underline hover:text-primary/80"
                          >
                            politique de confidentialité
                          </a>
                          <label htmlFor="accept-terms" className="cursor-pointer">
                            . Je comprends que le droit de rétractation ne s'applique pas à une réservation à date déterminée.
                          </label>
                        </p>
                      </div>
                      {termsError && !acceptedTerms && (
                        <p className="text-xs text-destructive break-words">
                          Veuillez accepter les conditions de réservation pour envoyer votre demande.
                        </p>
                      )}
                    </div>

                    <button
                      type="submit"
                      disabled={mutation.isPending}
                      className="gradient-lagoon min-h-[44px] w-full rounded-full px-6 py-3 text-sm font-semibold text-primary-foreground shadow-soft transition-opacity disabled:opacity-50 hover:brightness-110 cursor-pointer"
                    >
                      {mutation.isPending ? "Envoi en cours..." : "Envoyer ma demande"}
                    </button>
                    <p className="text-center text-xs text-muted-foreground">
                      Aucun paiement en ligne : vous réglez par virement bancaire après validation.
                    </p>
                  </form>
                )}
              </div>
            </aside>
          </div>
        </section>
      </div>
    </SiteLayout>
  );
}
