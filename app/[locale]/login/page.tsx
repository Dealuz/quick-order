"use client";

import * as React from "react";
import { useSearchParams, useParams } from "next/navigation";
import { useTranslations } from "next-intl";
import Image from "next/image";
import { AlertCircle, ArrowRight, ShieldCheck } from "lucide-react";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { clearLegacyAuthStorage } from "@/lib/auth-tokens";

const ERROR_MESSAGES: Record<string, string> = {
  invalid_oauth_state:
    "Your sign-in session expired or could not be verified. Please try again.",
  token_exchange_failed:
    "Could not complete sign-in with Dealuz. Please try again.",
  oauth_network_error:
    "Unable to reach Dealuz authentication server. Check your internet connection.",
};

export default function LoginPage() {
  const t = useTranslations();
  const searchParams = useSearchParams();
  const params = useParams();
  const locale = typeof params?.locale === "string" ? params.locale : "en";
  const oauthError = searchParams.get("error");

  React.useEffect(() => {
    // Clean Cutover: automatically wipe any legacy localStorage JWTs
    clearLegacyAuthStorage();
  }, []);

  const errorText = oauthError
    ? ERROR_MESSAGES[oauthError] || oauthError
    : null;

  const ssoLoginHref = `/api/auth/login?locale=${encodeURIComponent(locale)}&returnTo=${encodeURIComponent("/dashboard")}`;

  return (
    <div className="relative min-h-screen flex flex-col justify-between overflow-hidden bg-background text-foreground transition-colors duration-300">
      <div className="absolute top-[-20%] left-[-10%] w-[600px] h-[600px] rounded-full bg-primary/5 blur-[120px] pointer-events-none" />
      <div className="absolute bottom-[-20%] right-[-10%] w-[600px] h-[600px] rounded-full bg-sub-primary/5 blur-[120px] pointer-events-none" />

      <header className="relative z-10 w-full max-w-7xl mx-auto px-6 py-6 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Image
            src="/Logo.svg"
            alt="Dealuz"
            width={36}
            height={36}
            className="rounded-md shadow-lg shadow-primary/10"
            priority
          />
          <span className="font-extrabold text-lg tracking-tight text-foreground">
            {t("app.name")}
          </span>
        </div>
        <LanguageSwitcher />
      </header>

      <main className="relative z-10 flex-1 flex items-center justify-center px-4 py-12">
        <div className="w-full max-w-md">
          <Card className="border-border shadow-xl shadow-foreground/5">
            <CardHeader className="items-center text-center pb-4">
              <Image
                src="/Logo.svg"
                alt="Dealuz"
                width={56}
                height={56}
                className="mb-3 rounded-md shadow-xl shadow-primary/10"
                priority
              />
              <Badge variant="secondary" className="mb-2 gap-1.5 text-xs">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                Single Sign-On (PKCE)
              </Badge>
              <CardTitle className="text-xl font-bold tracking-tight">
                {t("app.name")}
              </CardTitle>
              <CardDescription className="text-xs sm:text-sm">
                Sign in with your Dealuz account to capture orders with
                workspace-controlled permissions.
              </CardDescription>
            </CardHeader>

            <CardContent className="space-y-5">
              {errorText && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive"
                >
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{errorText}</span>
                </div>
              )}

              <a
                href={ssoLoginHref}
                className={`${buttonVariants({ size: "lg" })} w-full min-h-12 font-semibold gap-2.5 shadow-lg shadow-primary/15`}
              >
                <span
                  aria-hidden="true"
                  className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-white/15 text-xs font-extrabold"
                >
                  D
                </span>
                <span>Sign in with Dealuz</span>
                <ArrowRight className="h-4 w-4 ml-auto" />
              </a>

              <div className="rounded-lg bg-muted/50 border border-border/60 p-3.5 text-xs text-muted-foreground space-y-1">
                <p className="font-semibold text-foreground">
                  No separate password needed
                </p>
                <p>
                  You will be redirected to Dealuz Core to authenticate once.
                  Your session is protected with HttpOnly cookies and scoped to
                  Quick Order permissions.
                </p>
              </div>
            </CardContent>
          </Card>
        </div>
      </main>

      <footer className="relative z-10 w-full max-w-7xl mx-auto px-6 py-6 text-center text-xs text-muted-foreground font-semibold">
        © {new Date().getFullYear()} Dealuz. {t("app.tagline")}.
      </footer>
    </div>
  );
}
