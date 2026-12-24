import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Storefront } from "@/routes/index";
import { KITS, SHOP } from "@/lib/storefront-data";
import { calculatePixOrder, pixPaymentInputSchema } from "@/lib/pix-payment";

vi.mock("@/lib/pix-payment.functions", () => ({
 createPixPayment:vi.fn(), getPixPaymentStatus:vi.fn(),
 getPixRateLimit:vi.fn().mockResolvedValue({limit:3,used:0,blocked:false}),
}));
vi.mock("@tanstack/react-start",()=>({useServerFn:(fn:unknown)=>fn}));

const input=pixPaymentInputSchema.parse({customerName:"Comprador de Teste",customerDocument:"52998224725",customerEmail:"comprador@example.com",customerPhone:"11912345678",postalCode:"01310100",address:"Avenida Paulista",addressNumber:"100",complement:"",neighborhood:"Centro",city:"São Paulo",state:"SP",includeKit:true,kitId:"kit1",kitQuantity:1,extras:[],bumpSelected:false,coupon:"",shippingId:"free",tracking:{}});

describe("Cooler checkout replacement",()=>{
 it("switches the cooler photo and allows all four extras without showing old products",()=>{
  const {container}=render(<QueryClientProvider client={new QueryClient()}><Storefront/></QueryClientProvider>);
  const checkout=container.querySelector<HTMLElement>("#checkout");
  if(!checkout)throw new Error("Missing checkout");
  const firstStep=checkout.querySelector<HTMLElement>('[data-ck-step="1"]');
  if(!firstStep)throw new Error("Missing first step");
  const controls=within(firstStep);
  fireEvent.click(controls.getByRole("button",{name:"Voltagem 220V"}));
  const image=checkout.querySelector<HTMLImageElement>(".source-checkout-item img");
  expect(image?.src).toContain("climatizador-ventisol-220v.png");
  expect(controls.getByRole("button",{name:"Voltagem 220V"}).getAttribute("aria-pressed")).toBe("true");
  for(const product of SHOP){
   const article=controls.getByText(product.name,{exact:true}).closest("article");
   if(!article)throw new Error("Missing additional product");
   fireEvent.click(within(article).getByRole("button",{name:"+ Adicionar"}));
   expect(Array.from(firstStep.querySelectorAll<HTMLImageElement>(".source-checkout-item img")).map(img=>img.alt)).toContain(product.name);
  }
  expect(checkout.textContent).not.toContain("Ventilador De Teto LED");
  expect(checkout.textContent).not.toContain("Jaqueta ASX");
  expect(checkout.textContent).not.toContain("Kit Ferramentas 4 em 1");
  for(const retired of ["Jogo de Talheres Tramontina Búzios","Caixa Sanfonada de Ferramentas 168 Peças","Guarda-chuva Dobrável Vivenpro","Kit Whey Protein 1kg + Creatina Monohidratada 250g Growth"]){
   expect(checkout.textContent).not.toContain(retired);
  }
  expect(checkout.querySelector<HTMLButtonElement>("#pay-btn")?.disabled).toBe(false);
 });
 it.each(KITS)("charges only the server price for $subtitle",kit=>{
  expect(calculatePixOrder({...input,kitId:kit.id}).amount).toBe(kit.price);
 });
});
