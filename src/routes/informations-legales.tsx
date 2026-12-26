import { createFileRoute } from "@tanstack/react-router";
import { SiteLayout } from "@/components/site/SiteLayout";
import { LEGAL } from "@/lib/legal";
import {
  CONTACT_EMAIL,
  DEPOSIT_RATE,
  SCHEDULE_LABEL,
  SITE_NAME,
  WHATSAPP_DISPLAY,
} from "@/lib/site";

export const Route = createFileRoute("/informations-legales")({
  head: () => ({
    meta: [
      { title: `Informations légales — ${SITE_NAME}` },
      {
        name: "description",
        content: `Mentions légales, conditions de réservation et politique de confidentialité de ${SITE_NAME}.`,
      },
    ],
  }),
  component: InformationsLegalesPage,
});

function InformationsLegalesPage() {
  const depositPercent = Math.round(DEPOSIT_RATE * 100);

  return (
    <SiteLayout>
      <div className="mx-auto w-full max-w-3xl px-4 py-10 md:py-14 min-w-0">
        <h1 className="font-display text-3xl md:text-4xl text-foreground break-words">
          Informations légales
        </h1>
        <p className="mt-4 text-sm md:text-base text-muted-foreground leading-relaxed break-words">
          {`Cette page regroupe les mentions légales, les conditions de réservation et la politique de confidentialité de ${SITE_NAME}.`}
        </p>

        <nav
          aria-label="Sommaire des informations légales"
          className="mt-6 rounded-2xl border border-border bg-card p-4 shadow-soft min-w-0"
        >
          <ul className="flex flex-col sm:flex-row sm:flex-wrap gap-1 sm:gap-4 text-sm font-medium">
            <li>
              <a
                href="#mentions-legales"
                className="inline-flex min-h-[44px] w-full sm:w-auto items-center text-primary hover:underline break-words"
              >
                1. Mentions légales
              </a>
            </li>
            <li>
              <a
                href="#conditions-de-reservation"
                className="inline-flex min-h-[44px] w-full sm:w-auto items-center text-primary hover:underline break-words"
              >
                2. Conditions de réservation
              </a>
            </li>
            <li>
              <a
                href="#confidentialite"
                className="inline-flex min-h-[44px] w-full sm:w-auto items-center text-primary hover:underline break-words"
              >
                3. Confidentialité
              </a>
            </li>
          </ul>
        </nav>

        <section id="mentions-legales" className="mt-10 scroll-mt-24 space-y-4 min-w-0">
          <h2 className="font-display text-2xl text-foreground break-words">
            Mentions légales
          </h2>
          <p className="text-sm md:text-base text-foreground/90 leading-relaxed break-words">
            {`Éditeur du site : ${LEGAL.editeur}`}
          </p>
          <p className="text-sm md:text-base text-foreground/90 leading-relaxed break-words">
            {`Contact : e-mail ${CONTACT_EMAIL} ; WhatsApp ${WHATSAPP_DISPLAY}`}
          </p>
          <p className="text-sm md:text-base text-foreground/90 leading-relaxed break-words">
            Directeur de la publication : l'éditeur du site.
          </p>
          <p className="text-sm md:text-base text-foreground/90 leading-relaxed break-words">
            Hébergement : Vercel Inc., 340 S Lemon Ave #4133, Walnut, CA 91789,
            États-Unis (vercel.com). Base de données : Supabase.
          </p>
          <p className="text-sm md:text-base text-foreground/90 leading-relaxed break-words">
            Propriété intellectuelle : les textes, photos et éléments de ce site
            sont protégés. Toute reproduction sans autorisation est interdite.
          </p>
          <p className="text-sm md:text-base text-foreground/90 leading-relaxed break-words">
            Responsabilité : les informations du site sont données à titre
            indicatif. Une villa n'est réservée qu'après validation de votre
            demande par le gestionnaire et réception de votre paiement.
          </p>
        </section>

        <section
          id="conditions-de-reservation"
          className="mt-12 scroll-mt-24 space-y-4 min-w-0"
        >
          <h2 className="font-display text-2xl text-foreground break-words">
            Conditions de réservation
          </h2>
          <p className="text-sm md:text-base text-foreground/90 leading-relaxed break-words">
            1. Réservation : vous envoyez une demande de réservation en ligne.
            Une fois la demande envoyée, vous recevez une référence et les
            coordonnées bancaires pour effectuer le virement. La réservation est
            confirmée par le gestionnaire à la réception de votre virement.
          </p>
          <p className="text-sm md:text-base text-foreground/90 leading-relaxed break-words">
            2. Prix : le prix est calculé par nuit et par adulte, selon la villa.
            Au-delà du nombre d'adultes prévu au tarif normal (seuil indiqué ou
            capacité de base de la villa), une majoration de 15 % s'applique
            pour chaque adulte supplémentaire. Les enfants sont gratuits. Le
            total comprend le prix du séjour et les frais de ménage de la villa,
            indiqués dans le récapitulatif avant l'envoi de votre demande.
          </p>
          <p className="text-sm md:text-base text-foreground/90 leading-relaxed break-words">
            {`3. Paiement : le paiement se fait par virement bancaire, selon l'option choisie lors de la demande (règlement total ou acompte de ${depositPercent} %, avec ou sans caution). Indiquez obligatoirement votre référence dans le motif du virement. Si vous choisissez l'acompte, le solde est à régler au plus tard 48 h avant votre arrivée, ou immédiatement si l'arrivée est proche.`}
          </p>
          <p className="text-sm md:text-base text-foreground/90 leading-relaxed break-words">
            4. Caution : si une caution est demandée, son montant est indiqué sur
            la fiche de la villa et dans votre justificatif. Elle est restituée
            après le départ, sous réserve de l'état de la villa.
          </p>
          <p className="text-sm md:text-base text-foreground/90 leading-relaxed break-words">
            5. Taxes locales : les éventuelles taxes locales, dont la taxe de
            séjour, sont précisées par le gestionnaire.
          </p>
          <p className="text-sm md:text-base text-foreground/90 leading-relaxed break-words">
            {`6. Horaires : ${SCHEDULE_LABEL}.`}
          </p>
          <p className="text-sm md:text-base text-foreground/90 leading-relaxed break-words">
            7. Annulation : vous pouvez annuler gratuitement à tout moment
            depuis la page « Suivre ma réservation ». Tant que votre demande
            n'est pas confirmée, l'annulation est immédiate. Après la
            confirmation, vous y faites une demande d'annulation et de
            remboursement, et les sommes déjà versées vous sont remboursées sous
            24 h. Si le gestionnaire ne peut pas honorer votre réservation, les
            sommes versées vous sont intégralement remboursées.
          </p>
          <p className="text-sm md:text-base text-foreground/90 leading-relaxed break-words">
            8. Droit de rétractation : « Conformément à l'article L221-28 12° du
            Code de la consommation, le droit de rétractation ne s'applique pas
            aux prestations d'hébergement fournies à une date ou selon une
            périodicité déterminée. Votre réservation est donc ferme dès sa
            confirmation. »
          </p>
          <p className="text-sm md:text-base text-foreground/90 leading-relaxed break-words">
            9. Voyageurs : les demandes peuvent dépasser la capacité de base
            indiquée sur la fiche de la villa (avec majoration de 15 % par
            adulte supplémentaire au-delà du seuil prévu ; enfants gratuits),
            dans la limite de 40 adultes et 40 enfants par réservation.
          </p>
          <p className="text-sm md:text-base text-foreground/90 leading-relaxed break-words">
            {`10. Réclamations et médiation : pour toute réclamation, contactez-nous par e-mail ou WhatsApp. En cas de litige non résolu, vous pouvez recourir gratuitement au médiateur de la consommation : ${LEGAL.mediateur}.`}
          </p>
          <p className="text-sm md:text-base text-foreground/90 leading-relaxed break-words">
            11. Droit applicable : le droit français s'applique.
          </p>
        </section>

        <section id="confidentialite" className="mt-12 scroll-mt-24 space-y-4 min-w-0">
          <h2 className="font-display text-2xl text-foreground break-words">
            Confidentialité
          </h2>
          <p className="text-sm md:text-base text-foreground/90 leading-relaxed break-words">
            Responsable du traitement : l'éditeur du site (voir les mentions
            légales).
          </p>
          <p className="text-sm md:text-base text-foreground/90 leading-relaxed break-words">
            Données collectées : nom, adresse e-mail, téléphone, adresse du
            domicile, villa et dates choisies, nombre de personnes, option de
            paiement et référence. En cas de demande de remboursement : titulaire
            du compte, IBAN et BIC.
          </p>
          <p className="text-sm md:text-base text-foreground/90 leading-relaxed break-words">
            Utilisation : ces données servent uniquement à gérer votre
            réservation, votre paiement et les éventuels remboursements, et à
            respecter les obligations légales (notamment comptables). Elles ne
            sont pas revendues.
          </p>
          <p className="text-sm md:text-base text-foreground/90 leading-relaxed break-words">
            Destinataires : le gestionnaire du site ; les prestataires
            techniques (Vercel pour l'hébergement, Supabase pour la base de
            données) ; WhatsApp (Meta), uniquement si vous choisissez d'y envoyer
            votre justificatif. Certains prestataires peuvent être situés hors de
            l'Union européenne, avec les garanties prévues par la réglementation.
          </p>
          <p className="text-sm md:text-base text-foreground/90 leading-relaxed break-words">
            Conservation : le temps nécessaire à la gestion de votre réservation,
            puis pendant les durées légales applicables (notamment comptables).
          </p>
          <p className="text-sm md:text-base text-foreground/90 leading-relaxed break-words">
            {`Vos droits : accès, rectification, effacement, opposition, limitation et portabilité de vos données, en écrivant à ${CONTACT_EMAIL}. Vous pouvez aussi saisir la CNIL (cnil.fr).`}
          </p>
          <p className="text-sm md:text-base text-foreground/90 leading-relaxed break-words">
            Cookies : ce site n'utilise pas de cookie publicitaire ni d'outil de
            mesure d'audience.
          </p>
          <p className="text-sm md:text-base text-foreground/90 leading-relaxed break-words">
            {`Dernière mise à jour : ${LEGAL.dateMiseAJour}.`}
          </p>
        </section>
      </div>
    </SiteLayout>
  );
}
