import { createFileRoute } from "@tanstack/react-router";
import { Storefront } from "./index";

export const Route = createFileRoute("/asx")({
  head: () => ({
    meta: [
      { title: "NR Capacetes | Norisk" },
      { name: "description", content: "Confira os capacetes Norisk da NR Capacetes." },
      { property: "og:title", content: "NR Capacetes | Norisk" },
      { property: "og:description", content: "Confira os capacetes Norisk da NR Capacetes." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap",
      },
    ],
  }),
  component: AsxPage,
});

function AsxPage() {
  return <Storefront />;
}