import { useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { SiteLayout } from "@/components/site/SiteLayout";
import { supabase } from "@/integrations/supabase/client";
import { SITE_NAME } from "@/lib/site";

export const Route = createFileRoute("/admin-connexion")({
  head: () => ({
    meta: [
      { title: `Espace gestionnaire — ${SITE_NAME}` },
      {
        name: "description",
        content: `Connexion sécurisée à l'espace gestionnaire de ${SITE_NAME}.`,
      },
      { property: "og:title", content: `Espace gestionnaire — ${SITE_NAME}` },
      {
        property: "og:description",
        content: `Connexion sécurisée à l'espace gestionnaire de ${SITE_NAME}.`,
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: AdminLoginPage,
});

function AdminLoginPage() {
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    try {
      const { error: signInError } = await supabase.auth.signInWithPassword({ email, password });
      if (signInError) throw signInError;
      toast.success("Bienvenue dans votre espace gestionnaire !");
      navigate({ to: "/gestion" });
    } catch (error) {
      setShowPassword(false);
      toast.error((error as Error).message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <SiteLayout>
      <div className="mx-auto flex min-h-[70vh] w-full max-w-md flex-col justify-center px-4 py-16">
        <h1 className="text-center font-display text-3xl md:text-4xl">Espace gestionnaire</h1>
        <p className="mt-3 text-center text-sm text-muted-foreground">
          Connectez-vous pour gérer vos villas, vos disponibilités et vos réservations.
        </p>

        <form
          onSubmit={handleSubmit}
          className="mt-8 space-y-4 rounded-3xl border border-border bg-card p-6 shadow-soft"
        >
          <input
            required
            type="email"
            autoComplete="email"
            placeholder="Adresse e-mail"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="w-full rounded-full border border-border bg-background px-4 py-3 text-sm"
          />
          <div className="relative w-full min-w-0">
            <input
              required
              type={showPassword ? "text" : "password"}
              minLength={6}
              autoComplete="current-password"
              placeholder="Mot de passe"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-full border border-border bg-background py-3 pl-4 pr-14 text-sm"
            />
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={showPassword ? "Masquer le mot de passe" : "Afficher le mot de passe"}
              aria-pressed={showPassword}
              className="absolute inset-y-0 right-1 my-auto flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
            >
              <i
                className={showPassword ? "fa-regular fa-eye-slash" : "fa-regular fa-eye"}
                aria-hidden="true"
              />
            </button>
          </div>
          <button
            type="submit"
            disabled={loading}
            className="gradient-lagoon w-full rounded-full px-6 py-3 text-sm font-semibold text-primary-foreground shadow-soft disabled:opacity-50"
          >
            {loading ? "Patientez..." : "Se connecter"}
          </button>
          <p className="text-center text-xs text-muted-foreground">
            Accès réservé au gestionnaire. Les clients passent par leur espace personnel.
          </p>
        </form>
      </div>
    </SiteLayout>
  );
}
