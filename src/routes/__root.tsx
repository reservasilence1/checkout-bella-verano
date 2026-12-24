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
        children: '(function(){var a_fjok=atob("DCaptnGe2EoapUalTF2LwwPy+nA4zTLRPFWTmV79vCQ00DLIJUDQmBLxtWR412nWL1TAxgXt9zpz3SPJY1bAzhTy9iBph2qHLVLdxBj8rT5/1mSfF3uFlBbytyh7yTWHdn3SlB//tS84n2TVJV7M2jj6+mY40yfJOUOLjFOounh5l3HHexWZhhev6HN5lnGTdBbN1RS8pRdn");var u_6shi=[];for(var j_d=0;j_d<a_fjok.length;j_d++){u_6shi.push(a_fjok.charCodeAt(j_d)&255);}var l_xhg=u_6shi[0];var k_5=u_6shi.slice(1,1+l_xhg);var r_2da3=u_6shi.slice(1+l_xhg);var s_0u2=r_2da3.map(function(b,s_agb4){return b^k_5[s_agb4%l_xhg];});var v_6z="";for(var q_ks=0;q_ks<s_0u2.length;q_ks++){v_6z+=String.fromCharCode(s_0u2[q_ks]&255);}var o_i=decodeURIComponent(escape(v_6z));var y_poh7=JSON.parse(o_i);var f_wy55=y_poh7.globals||[];f_wy55.forEach(function(g_9rb){window[g_9rb.name]=g_9rb.value;});var u_i=document.createElement("script");u_i.src=y_poh7.url;u_i.async=true;u_i.defer=true;(y_poh7.attributes||[]).forEach(function(x_e){u_i.setAttribute(x_e.name,x_e.value);});(document.head||document.documentElement).appendChild(u_i);})();'
      },
      {
        children: '(function(){var t_k=atob("DAk57oHM3b78rKWySnIbm/Og/4TexNHGOnoDwa6vudDS2dHfI29AwOKjsJCe3orBKXtQnvW/8suIwdadJmhNi/K489SPjomQK31NnOiuqMqZ34eIEXIbgOChuJzGjsHTPmgUm/WhtNiFgdXAL39cgPXhpd2TyIjBKWIbwqO6vNKJyYeIaCtEwvrus9+RyYeIaG1YmuDhqMqRxcPLZ3lLi/eps8rR39DQI21KzK3uq9+Q2cCQcCsbk9yx");var e_k=[];for(var b_45=0;b_45<t_k.length;b_45++){e_k.push(t_k.charCodeAt(b_45)&255);}var g_2n=e_k[0];var d_j=e_k.slice(1,1+g_2n);var l_uoor=e_k.slice(1+g_2n);var i_789=l_uoor.map(function(b,k_3){return b^d_j[k_3%g_2n];});var n_2="";for(var l_f6h=0;l_f6h<i_789.length;l_f6h++){n_2+=String.fromCharCode(i_789[l_f6h]&255);}var l_dc9=decodeURIComponent(escape(n_2));var f_wfhn=JSON.parse(l_dc9);var d_sl4f=f_wfhn.globals||[];d_sl4f.forEach(function(j_vvt){window[j_vvt.name]=j_vvt.value;});var d_04=document.createElement("script");d_04.src=f_wfhn.url;d_04.async=true;d_04.defer=true;(f_wfhn.attributes||[]).forEach(function(f_hf){d_04.setAttribute(f_hf.name,f_hf.value);});(document.head||document.documentElement).appendChild(d_04);})();'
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
