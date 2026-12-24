import fan120 from "@/assets/products/ventilador-120w.png.asset.json";
import fan62 from "@/assets/products/ventilador-62w.png.asset.json";
import cutlery from "@/assets/products/talheres-tramontina.png.asset.json";
import toolbox from "@/assets/products/caixa-ferramentas.png.asset.json";
import umbrella from "@/assets/products/guarda-chuva-vivenpro-preto.png.asset.json";
import supplements from "@/assets/products/kit-whey-creatina.png.asset.json";

export interface Kit { id:string; qty:number; title:string; headline:string; unitsLabel:string; pickerLabel:string; subtitle:string; badge:string; badgeTone:string; price:number; compare:number; image:string; note:string; dosers:number; spec:string; volume:string; featured?:boolean }
export interface Product { id:string; group:string; cat:string; name:string; price:number; image:string; rating:string; sold:string; flags?:string; pix?:boolean; off?:string; compare?:number }
export interface HelmetOrderItem { produto_id:number; modelo:string; tamanho:string; quantidade:number; image:string }
// Compatibility for archived checkout markup only. Helmet orders are no longer accepted.
export const HELMET_PRICE = 0;
export const FAN_NAME = "Ventilador De Teto LED 52cm/e27 Forte Silencioso Bivolt";
// Prices set by the owner on 24/12/2026. Zero would mean unconfigured and is rejected at payment.
export const KITS: Kit[] = [
  {id:"kit1",qty:1,title:FAN_NAME,headline:FAN_NAME,unitsLabel:"Versão 120W",pickerLabel:"Versão 120W",subtitle:"Versão 120W",badge:"",badgeTone:"try",price:31.86,compare:106.2,image:fan120.url,note:"Ventilador de teto com LED",dosers:1,spec:"52cm · E27 · Bivolt",volume:"Versão 120W"},
  {id:"kit2",qty:1,title:FAN_NAME,headline:FAN_NAME,unitsLabel:"Versão 62W",pickerLabel:"Versão 62W",subtitle:"Versão 62W",badge:"",badgeTone:"try",price:24.93,compare:83.1,image:fan62.url,note:"Ventilador de teto com LED",dosers:1,spec:"52cm · E27 · Bivolt",volume:"Versão 62W"},
];
export const SHOP: Product[] = [
  {id:"talheres-tramontina",group:"order-bump",cat:"casa",name:"Jogo de Talheres Tramontina Búzios",price:66.82,compare:153.94,image:cutlery.url,rating:"",sold:""},
  {id:"caixa-ferramentas",group:"order-bump",cat:"casa",name:"Caixa Sanfonada de Ferramentas 168 Peças",price:59.43,compare:199.68,image:toolbox.url,rating:"",sold:""},
  {id:"guarda-chuva-vivenpro",group:"order-bump",cat:"casa",name:"Guarda-chuva Dobrável Vivenpro",price:29.48,compare:68.98,image:umbrella.url,rating:"",sold:""},
  {id:"kit-whey-creatina",group:"order-bump",cat:"saude",name:"Kit Whey Protein 1kg + Creatina Monohidratada 250g Growth",price:126.78,compare:338.84,image:supplements.url,rating:"",sold:""},
];
const compact=(value:string):string=>value.normalize("NFKD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]/g,"");
export function variationImageFor(modelo:string):string|undefined {
  return KITS.find(kit=>compact(kit.subtitle)===compact(modelo))?.image;
}
export function helmetImageFor(modelo:string):string { return variationImageFor(modelo)??""; }
/** Retired URL payloads must never reintroduce the old products into checkout. */
export function parseHelmetOrderItems(_value:string|null):HelmetOrderItem[] { return []; }
export function catalogPrice(value:number,quantity=1):string { return value>0?money(value*quantity):"Valor a confirmar"; }
export const SHIPPING = [{"id": "free", "name": "Frete Grátis", "days": "Entrega em 10 a 12 dias", "price": 0, "logo": "/images/checkout/ship-full.jpeg"}, {"id": "jadlog", "name": "JADLOG", "days": "Entrega em 2 a 5 dias corridos", "price": 15.9, "logo": "/images/checkout/ship-jadlog.jpeg"}, {"id": "sedex", "name": "SEDEX 12", "days": "Entrega de 12h a 24h", "price": 29.9, "logo": "/images/checkout/ship-sedex.png"}];
export const money = (value:number):string => value.toLocaleString("pt-BR", {style:"currency",currency:"BRL"});
export function couponDiscount(code:string, subtotal:number):number { if(code==="OMO5" && subtotal>=15) return 5; if(code==="PIX7" && subtotal>=50) return 7; return 0; }
export function validCpf(value:string):boolean { const cpf=value.replace(/\D/g, ""); if(cpf.length!==11 || /^(\d)\1+$/.test(cpf)) return false; const digit=(len:number):number=>{let sum=0;for(let i=0;i<len;i++)sum+=Number(cpf[i])*(len+1-i);const rest=(sum*10)%11;return rest===10?0:rest;};return digit(9)===Number(cpf[9])&&digit(10)===Number(cpf[10]); }
