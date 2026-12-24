import cooler127 from "@/assets/products/climatizador-ventisol-127v.png.asset.json";
import cooler220 from "@/assets/products/climatizador-ventisol-220v.png.asset.json";
import mondial from "@/assets/products/ventilador-mondial.png.asset.json";
import pool from "@/assets/products/piscina-inflavel.png.asset.json";
import cooler from "@/assets/products/caixa-termica-primeplas.png.asset.json";
import washer from "@/assets/products/lavadora-vonder.png.asset.json";

export interface Kit { id:string; qty:number; title:string; headline:string; unitsLabel:string; pickerLabel:string; subtitle:string; badge:string; badgeTone:string; price:number; compare:number; image:string; note:string; dosers:number; spec:string; volume:string; featured?:boolean }
export interface Product { id:string; group:string; cat:string; name:string; price:number; image:string; rating:string; sold:string; flags?:string; pix?:boolean; off?:string; compare?:number }
export interface HelmetOrderItem { produto_id:number; modelo:string; tamanho:string; quantidade:number; image:string }
// Compatibility for archived checkout markup only. Helmet orders are no longer accepted.
export const HELMET_PRICE = 0;
export const MAIN_PRODUCT_NAME = "Climatizador Ventisol 5 em 1 CLIN16 Pro 3 Velocidades 16L 130W - Cinza";
// Prices set by the owner on 24/12/2026. Zero would mean unconfigured and is rejected at payment.
export const KITS: Kit[] = [
  {id:"kit1",qty:1,title:MAIN_PRODUCT_NAME,headline:MAIN_PRODUCT_NAME,unitsLabel:"Voltagem 127V",pickerLabel:"Voltagem 127V",subtitle:"Voltagem 127V",badge:"",badgeTone:"try",price:98.53,compare:370.4,image:cooler127.url,note:"Climatizador Ventisol 5 em 1",dosers:1,spec:"16L · 130W · 3 velocidades",volume:"Voltagem 127V"},
  {id:"kit2",qty:1,title:MAIN_PRODUCT_NAME,headline:MAIN_PRODUCT_NAME,unitsLabel:"Voltagem 220V",pickerLabel:"Voltagem 220V",subtitle:"Voltagem 220V",badge:"",badgeTone:"try",price:98.53,compare:370.4,image:cooler220.url,note:"Climatizador Ventisol 5 em 1",dosers:1,spec:"16L · 130W · 3 velocidades",volume:"Voltagem 220V"},
];
export const SHOP: Product[] = [
  {id:"ventilador-mondial",group:"order-bump",cat:"casa",name:"Ventilador MONDIAL 140W Super Turbo 8 Pás Preto 140W 11V 40cm",price:89.52,compare:209.98,image:mondial.url,rating:"",sold:""},
  {id:"piscina-inflavel",group:"order-bump",cat:"casa",name:"Piscina Inflavel Retangular Até 2330l Com Bomba Eletrica",price:68.82,compare:169.93,image:pool.url,rating:"",sold:""},
  {id:"caixa-termica-primeplas",group:"order-bump",cat:"casa",name:"Caixa Térmica Primeplas Compact 360 Média 20 Litros Preto",price:31.49,compare:61.65,image:cooler.url,rating:"",sold:""},
  {id:"lavadora-vonder",group:"order-bump",cat:"casa",name:"Lavadora De Alta Pressão Vonder 1400w Lav 1600 Amarelo 127 V",price:129.82,compare:335.89,image:washer.url,rating:"",sold:""},
];
const compact=(value:string):string=>value.normalize("NFKD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]/g,"");
/** Only catalog voltages are accepted; unrelated values never select another product. */
export function kitForVariation(value:string|null):Kit|undefined {
  if(!value)return undefined;
  const normalized=compact(value);
  return KITS.find(kit=>[compact(kit.subtitle),compact(kit.subtitle.replace("Voltagem ","")),compact(kit.subtitle.replace("Voltagem ","").replace("V",""))].includes(normalized));
}
export function kitFromSearch(params:URLSearchParams):Kit|undefined {
  for(const key of ["variacao","modelo","voltagem"]){
    const kit=kitForVariation(params.get(key));
    if(kit)return kit;
  }
  return undefined;
}
export function variationImageFor(modelo:string):string|undefined {
  return kitForVariation(modelo)?.image;
}
export function helmetImageFor(modelo:string):string { return variationImageFor(modelo)??""; }
/** Retired URL payloads must never reintroduce the old products into checkout. */
export function parseHelmetOrderItems(_value:string|null):HelmetOrderItem[] { return []; }
export function catalogPrice(value:number,quantity=1):string { return value>0?money(value*quantity):"Valor a confirmar"; }
export const SHIPPING = [{"id": "free", "name": "Frete Grátis", "days": "Entrega em 10 a 12 dias", "price": 0, "logo": "/images/checkout/ship-full.jpeg"}, {"id": "jadlog", "name": "JADLOG", "days": "Entrega em 2 a 5 dias corridos", "price": 15.9, "logo": "/images/checkout/ship-jadlog.jpeg"}, {"id": "sedex", "name": "SEDEX 12", "days": "Entrega de 12h a 24h", "price": 29.9, "logo": "/images/checkout/ship-sedex.png"}];
export const money = (value:number):string => value.toLocaleString("pt-BR", {style:"currency",currency:"BRL"});
export function couponDiscount(code:string, subtotal:number):number { if(code==="OMO5" && subtotal>=15) return 5; if(code==="PIX7" && subtotal>=50) return 7; return 0; }
export function validCpf(value:string):boolean { const cpf=value.replace(/\D/g, ""); if(cpf.length!==11 || /^(\d)\1+$/.test(cpf)) return false; const digit=(len:number):number=>{let sum=0;for(let i=0;i<len;i++)sum+=Number(cpf[i])*(len+1-i);const rest=(sum*10)%11;return rest===10?0:rest;};return digit(9)===Number(cpf[9])&&digit(10)===Number(cpf[10]); }
