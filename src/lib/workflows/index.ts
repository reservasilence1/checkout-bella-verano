import { defineSchedule, hourly, registerWorkflows } from "@lovable.dev/workflows-sdk";
import { pixSalesCatchUp } from "./pix-sales-catch-up";

const pixSalesCatchUpSchedule = defineSchedule({
  id: "pix-sales-catch-up-hourly",
  workflow: pixSalesCatchUp,
  cadence: hourly(),
  timeZone: "America/Sao_Paulo",
  input: {},
  overlapPolicy: "skip",
});

export default registerWorkflows({ workflows: [pixSalesCatchUp], triggers: [pixSalesCatchUpSchedule] });
