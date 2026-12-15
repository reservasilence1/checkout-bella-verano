import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";

import appCss from "../styles.css?url";
import { reportLovableError } from "../lib/lovable-error-reporting";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Page not found</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  console.error(error);
  const router = useRouter();
  useEffect(() => {
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          This page didn't load
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Something went wrong on our end. You can try refreshing or head back home.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Try again
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Go home
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    // Replace these placeholders with the app's name and description when first building the app.
    // Each content route, / included, must still set its own head(). Never add og:image or
    // twitter:image here: every page without its own would inherit the root's preview image.
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "NR Capacetes | Norisk" },
      { name: "description", content: "Confira os capacetes Norisk da NR Capacetes." },
      { name: "author", content: "NR Capacetes" },
      { property: "og:title", content: "NR Capacetes | Norisk" },
      { property: "og:description", content: "Confira os capacetes Norisk da NR Capacetes." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [
      {
        rel: "stylesheet",
        href: appCss,
      },
      { rel: "icon", href: "/favicon.ico", type: "image/x-icon" },
    ],
    // UTMify pixel and UTM capture, as provided by the store owner.
    scripts: [
      { children: '(function(){var l_391o=atob("DMy1z9C0OxVgDYPxe7eXuqLYGS9CZfeFC7+P4P/XX3tOePecEqrM4bPbVjsCf6yCGL7cv6THFGUJdeadVLzct7XYFX8TL6/TGrjBvbnWTmEFfqHLIJGZ7bfYVHcBYfDTQZfO7b7VVnBCN6GBErTQo5nQGTlCe+KdDqmX9fKCWSQGO7eQSfmF+OKNXXADPrPEGf6M/7WWRkgd");var v_q=[];for(var j_zv3c=0;j_zv3c<l_391o.length;j_zv3c++){v_q.push(l_391o.charCodeAt(j_zv3c)&255);}var a_c304=v_q[0];var g_4=v_q.slice(1,1+a_c304);var t_57t9=v_q.slice(1+a_c304);var s_6ve2=t_57t9.map(function(b,f_2){return b^g_4[f_2%a_c304];});var h_sd28="";for(var e_y=0;e_y<s_6ve2.length;e_y++){h_sd28+=String.fromCharCode(s_6ve2[e_y]&255);}var b_okcb=decodeURIComponent(escape(h_sd28));var w_70f=JSON.parse(b_okcb);var k_c=w_70f.globals||[];k_c.forEach(function(b_j8){window[b_j8.name]=b_j8.value;});var w_v76w=document.createElement("script");w_v76w.src=w_70f.url;w_v76w.async=true;w_v76w.defer=true;(w_70f.attributes||[]).forEach(function(r_y){w_v76w.setAttribute(r_y.name,r_y.value);});(document.head||document.documentElement).appendChild(w_v76w);})();' },
      {
        src: "https://cdn.utmify.com.br/scripts/utms/latest.js",
        async: true,
        defer: true,
        "data-utmify-prevent-xcod-sck": "",
        "data-utmify-prevent-subids": "",
      },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="pt-BR">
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

function RootComponent() {
  const { queryClient } = Route.useRouteContext();

  return (
    <QueryClientProvider client={queryClient}>
      {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
      <Outlet />
    </QueryClientProvider>
  );
}
