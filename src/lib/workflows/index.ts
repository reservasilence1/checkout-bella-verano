import { defineSchedule, hourly, registerWorkflows } from "@lovable.dev/workflows-sdk";
import { pagapWebhook } from "./pagap-webhook";
import { utmifyDelivery } from "./utmify-delivery";
import { pixSalesCatchUp } from "./pix-sales-catch-up";

const pixSalesCatchUpSchedule = defineSchedule({
  id: "pix-sales-catch-up-hourly",
  workflow: pixSalesCatchUp,
  cadence: hourly(),
  timeZone: "America/Sao_Paulo",
  input: {},
  overlapPolicy: "skip",
});

export default registerWorkflows({ workflows: [pixSalesCatchUp, utmifyDelivery, pagapWebhook], triggers: [pixSalesCatchUpSchedule] });
