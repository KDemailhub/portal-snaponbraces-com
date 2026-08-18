/**
 * Root route — ported from the pre-migration src/App.tsx (providers/chrome),
 * index.html (head metadata + theme bootstrap) and src/main.tsx (init code).
 */
import { Suspense, useEffect } from "react";
import type { ReactNode } from "react";
import {
  createRootRouteWithContext,
  HeadContent,
  Outlet,
  Scripts,
} from "@tanstack/react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import appCss from "@/styles.css?url";

import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ThemeProvider } from "@/hooks/useTheme";
import { AuthProvider } from "@/hooks/useAuth";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { RelationalNavProvider } from "@/hooks/useRelationalNav";
import { ImpersonationProvider } from "@/hooks/useImpersonation";
import { AuthBootstrapProvider } from "@/hooks/useAuthBootstrap";
import { PermissionsProvider } from "@/hooks/usePermissions";
import { OrgModulesProvider } from "@/hooks/useOrgModules";
import { FabRegistryProvider } from "@/hooks/useFabRegistry";
import { NotificationsProvider } from "@/hooks/useNotifications";
import { useRootAdminBoot } from "@/hooks/useRootAdminBoot";
import RelationalPreviewDrawer from "@/components/RelationalPreviewDrawer";
import ScrollToTop from "@/components/ScrollToTop";
import ImpersonationBanner from "@/components/ImpersonationBanner";
import ConnectionPill from "@/components/ConnectionPill";
import OfflineBanner from "@/components/OfflineBanner";
import UpdateAvailablePrompt from "@/components/UpdateAvailablePrompt";
import ShortcutsOverlay from "@/components/ShortcutsOverlay";
import FloatingDock from "@/components/FloatingDock";
import SessionGuard from "@/components/SessionGuard";
import NotFound from "@/pages/NotFound";
import { clearChunkReloadGuard } from "@/lib/lazy-retry";
import { reportLovableError } from "@/lib/lovable-error-reporting";

// Pre-paint theme bootstrap — ported from index.html. Must run before first
// paint, so it ships as an inline head script (NOT a useEffect).
const THEME_BOOTSTRAP = `(function() {
  try {
    var theme = localStorage.getItem('theme') || 'light';
    document.documentElement.classList.remove('light', 'dark');
    document.documentElement.classList.add(theme);
    document.documentElement.style.colorScheme = theme;
  } catch (e) {}
})();`;

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "UTF-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1.0, viewport-fit=cover" },
      { title: "Snap-on Braces — Clinical Portal" },
      {
        name: "description",
        content:
          "Snap-on Braces secure clinical portal for orthodontic case management, treatment planning and patient reports.",
      },
      { name: "author", content: "Snap-on Braces" },
      { name: "theme-color", content: "#228fa0", media: "(prefers-color-scheme: light)" },
      { name: "theme-color", content: "#0a1517", media: "(prefers-color-scheme: dark)" },
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-status-bar-style", content: "default" },
      { name: "apple-mobile-web-app-title", content: "Snap-on" },
      { property: "og:type", content: "website" },
      { property: "og:url", content: "https://inkd.snaponbraces.com" },
      { property: "og:site_name", content: "Snap-on Braces" },
      { property: "og:title", content: "Snap-on Braces — Clinical Portal" },
      {
        property: "og:description",
        content:
          "Snap-on Braces secure clinical portal for orthodontic case management, treatment planning and patient reports.",
      },
      {
        property: "og:image",
        content:
          "https://storage.googleapis.com/gpt-engineer-file-uploads/PIDFlTZBK4OG1I6a6OIblnmrW322/social-images/social-1780507355772-Screenshot_2026-03-09_130233.webp",
      },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:site", content: "@SnaponBraces" },
      { name: "twitter:title", content: "Snap-on Braces — Clinical Portal" },
      {
        name: "twitter:description",
        content:
          "Snap-on Braces secure clinical portal for orthodontic case management, treatment planning and patient reports.",
      },
      {
        name: "twitter:image",
        content:
          "https://storage.googleapis.com/gpt-engineer-file-uploads/PIDFlTZBK4OG1I6a6OIblnmrW322/social-images/social-1780507355772-Screenshot_2026-03-09_130233.webp",
      },
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      // Web fonts must load through <link>, not a CSS @import (the CSS build
      // resolves @import from disk, which breaks the stylesheet in production).
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=DM+Sans:ital,opsz,wght@0,9..40,100..1000;1,9..40,100..1000&family=Space+Grotesk:wght@300..700&display=swap",
      },
      { rel: "canonical", href: "https://inkd.snaponbraces.com" },
      { rel: "manifest", href: "/manifest.json" },
      { rel: "icon", type: "image/x-icon", href: "/favicon.ico" },
      { rel: "apple-touch-icon", href: "/icons/apple-touch-icon.png" },
      { rel: "apple-touch-icon", sizes: "180x180", href: "/icons/apple-touch-icon.png" },
      { rel: "preconnect", href: "https://fsxwknptnclujqbqtuyy.supabase.co", crossOrigin: "anonymous" },
      { rel: "dns-prefetch", href: "https://fsxwknptnclujqbqtuyy.supabase.co" },
    ],
    scripts: [{ children: THEME_BOOTSTRAP }],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFound,
  errorComponent: RootErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

// Ported from App.tsx
const PageLoader = () => (
  <div className="min-h-screen flex bg-background">
    <div className="hidden md:flex flex-col w-64 border-r bg-card p-4 gap-4">
      <div className="h-8 w-32 rounded bg-muted animate-pulse" />
      <div className="space-y-2 mt-4">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="h-8 rounded bg-muted animate-pulse" style={{ width: `${70 + Math.random() * 30}%` }} />
        ))}
      </div>
    </div>
    <div className="flex-1 p-6 space-y-4">
      <div className="h-8 w-48 rounded bg-muted animate-pulse" />
      <div className="h-4 w-72 rounded bg-muted animate-pulse" />
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mt-6">
        {Array.from({ length: 3 }).map((_, i) => (
          <div key={i} className="h-32 rounded-lg bg-muted animate-pulse" />
        ))}
      </div>
    </div>
  </div>
);

const RootAdminBoot = () => {
  useRootAdminBoot();
  return null;
};

function RootComponent() {
  const { queryClient } = Route.useRouteContext();

  // ported from main.tsx — release the one-shot chunk-reload guard on boot
  useEffect(() => {
    clearChunkReloadGuard();
  }, []);

  return (
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <ThemeProvider>
          <AuthProvider>
            <ImpersonationProvider>
              <AuthBootstrapProvider>
                <OrgModulesProvider>
                <PermissionsProvider>
                  <NotificationsProvider>
                    <RootAdminBoot />
                    <RelationalNavProvider>
                      <FabRegistryProvider>
                        <TooltipProvider>
                          <Toaster />
                          <Sonner />
                          <SessionGuard>
                            <ScrollToTop />
                            <OfflineBanner />
                            <ImpersonationBanner />
                            <RelationalPreviewDrawer />
                            <ConnectionPill />
                            <UpdateAvailablePrompt />
                            <ShortcutsOverlay />
                            <FloatingDock />
                            <Suspense fallback={<PageLoader />}>
                              <Outlet />
                            </Suspense>
                          </SessionGuard>
                        </TooltipProvider>
                      </FabRegistryProvider>
                    </RelationalNavProvider>
                  </NotificationsProvider>
                </PermissionsProvider>
                </OrgModulesProvider>
              </AuthBootstrapProvider>
            </ImpersonationProvider>
          </AuthProvider>
        </ThemeProvider>
      </QueryClientProvider>
    </ErrorBoundary>
  );
}

function RootErrorComponent({ error }: { error: Error }) {
  console.error(error);
  useEffect(() => {
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);

  return (
    <div className="min-h-screen flex items-center justify-center bg-background p-6">
      <div className="max-w-md w-full text-center space-y-4 border rounded-lg bg-card p-8">
        <h1 className="text-lg font-semibold">This page didn't load</h1>
        <p className="text-sm text-muted-foreground">
          Something went wrong on our end. You can try refreshing or head back home.
        </p>
        <div className="flex items-center justify-center gap-2">
          <button
            className="px-4 py-2 rounded-md bg-primary text-primary-foreground text-sm"
            onClick={() => window.location.reload()}
          >
            Try again
          </button>
          <a href="/" className="px-4 py-2 rounded-md border text-sm">
            Go home
          </a>
        </div>
      </div>
    </div>
  );
}