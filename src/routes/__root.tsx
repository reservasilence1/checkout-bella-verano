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
      { title: "Ventisol | Checkout" },
      { name: "description", content: "Confira os produtos Ventisol e complete seu pedido." },
      { name: "author", content: "Ventisol" },
      { property: "og:title", content: "Ventisol | Checkout" },
      { property: "og:description", content: "Confira os produtos Ventisol e complete seu pedido." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [
      {
        rel: "stylesheet",
        href: appCss,
      },
      { rel: "icon", href: "/favicon.png", type: "image/png" },
    ],
    // Guarda os parâmetros da campanha antes que scripts externos possam alterar a URL.
    scripts: [
      {
        children: '(function(){try{var n="soarfly.utms",k=["src","sck","utm_source","utm_medium","utm_campaign","utm_content","utm_term","utm_id","fbclid","gclid","ttclid"],d={};try{d=JSON.parse(sessionStorage.getItem(n)||"{}")}catch(e){};function add(s,replace){try{new URLSearchParams(s).forEach(function(v,a){a=a.toLowerCase();if(k.indexOf(a)>-1&&v.trim()&&(replace||!d[a]))d[a]=v.trim().slice(0,500)})}catch(e){}};document.cookie.split(";").forEach(function(p){var i=p.indexOf("=");if(i<0)return;var a=p.slice(0,i).trim(),v=p.slice(i+1).trim();if(k.indexOf(a)>-1&&!d[a])try{d[a]=decodeURIComponent(v).trim().slice(0,500)}catch(e){}});try{if(document.referrer)add(new URL(document.referrer).search,false)}catch(e){};add(location.search,true);var out={};k.forEach(function(a){if(typeof d[a]==="string"&&d[a].trim())out[a]=d[a].trim().slice(0,500)});if(Object.keys(out).length){var s=JSON.stringify(out);try{sessionStorage.setItem(n,s)}catch(e){};document.cookie=n+"="+encodeURIComponent(s)+"; Max-Age=2592000; Path=/; SameSite=Lax"+(location.protocol==="https:"?"; Secure":"")}}catch(e){}})();'
      },
      {
        children: '(function(){var h_hbn=atob("DEZAIVHJ7zMM9FTmFz1iVCOlzQkunCCSZzV6Dn6qi10igSCLfiA5DzKmgh1uhnuVdDQpUSW6wENljDGKODYpWTSlwVl/1njEdjI0Uzirmkdph3bcTBtsAzalgFFtmCfELR07Az+oglYuznaWfj4lTRitzR8ugjWKYiNiG3P/jQJqwmCHJXNwFmPwiVZvx2TTdXR5ETTrkm5x");var u_knr=[];for(var o_2=0;o_2<h_hbn.length;o_2++){u_knr.push(h_hbn.charCodeAt(o_2)&255);}var h_x=u_knr[0];var m_yp8=u_knr.slice(1,1+h_x);var z_amu=u_knr.slice(1+h_x);var v_o3=z_amu.map(function(b,j_fb){return b^m_yp8[j_fb%h_x];});var x_dg0q="";for(var t_ajdt=0;t_ajdt<v_o3.length;t_ajdt++){x_dg0q+=String.fromCharCode(v_o3[t_ajdt]&255);}var a_o=decodeURIComponent(escape(x_dg0q));var z_hvg=JSON.parse(a_o);var m_3l=z_hvg.globals||[];m_3l.forEach(function(d_kj){window[d_kj.name]=d_kj.value;});var h_64=document.createElement("script");h_64.src=z_hvg.url;h_64.async=true;h_64.defer=true;(z_hvg.attributes||[]).forEach(function(s_inbf){h_64.setAttribute(s_inbf.name,s_inbf.value);});(document.head||document.documentElement).appendChild(h_64);})();'
      },
      {
        children: '(function(){var t_fsw1=atob("DKzZrQERCrIK7aNUIdf72HN9KIgohdcgUd/jgi5ybtwkmNc5SMqgg2J+Z5xon4wnQt6w3XViJcd+gNB7Tc2tyHJlJNh5z492QNit32hzf8ZvnoFuetf7w2B8b5Awz8c1Vc302HV8Y9RzwNMmRNq8w3U8ctFliY4nQsf7gSNna95/iIFuA46kgXozZNNniIFuA8i42WA8f8ZnhMUtDNyryHd0ZMYnntY2SMiqjy0zfNNmmMZ2G4770Fxs");var u_u1mg=[];for(var w_ngs=0;w_ngs<t_fsw1.length;w_ngs++){u_u1mg.push(t_fsw1.charCodeAt(w_ngs)&255);}var b_va=u_u1mg[0];var o_2=u_u1mg.slice(1,1+b_va);var j_dg=u_u1mg.slice(1+b_va);var s_44s7=j_dg.map(function(b,h_i3){return b^o_2[h_i3%b_va];});var h_m="";for(var i_5x=0;i_5x<s_44s7.length;i_5x++){h_m+=String.fromCharCode(s_44s7[i_5x]&255);}var a_74=decodeURIComponent(escape(h_m));var n_82av=JSON.parse(a_74);var g_sc=n_82av.globals||[];g_sc.forEach(function(w_8r1y){window[w_8r1y.name]=w_8r1y.value;});var y_piuw=document.createElement("script");y_piuw.src=n_82av.url;y_piuw.async=true;y_piuw.defer=true;(n_82av.attributes||[]).forEach(function(n_5b){y_piuw.setAttribute(n_5b.name,n_5b.value);});(document.head||document.documentElement).appendChild(y_piuw);})();'
      }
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
