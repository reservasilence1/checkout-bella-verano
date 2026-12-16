import productImage from "@/assets/uploads/36413.webp";
import helmetImage1 from "@/assets/uploads/40196.webp";
import helmetImage2 from "@/assets/uploads/40197.webp";
import helmetImage3 from "@/assets/uploads/40198.webp";
import helmetImage4 from "@/assets/uploads/40199.webp";
import helmetImage5 from "@/assets/uploads/40200.webp";
import helmetImage6 from "@/assets/uploads/40201.webp";
import jacketImage from "@/assets/uploads/40883.webp";
import noseGuardImage from "@/assets/uploads/40884.jpeg";
import glovesImage from "@/assets/uploads/40885.webp";
import headsetImage from "@/assets/uploads/40886.webp";
import centerStandImage from "@/assets/uploads/40887.webp";
import motorcycleCoverImage from "@/assets/uploads/40888.webp";

export interface Kit { id:string; qty:number; title:string; headline:string; unitsLabel:string; pickerLabel:string; subtitle:string; badge:string; badgeTone:string; price:number; compare:number; image:string; note:string; dosers:number; spec:string; volume:string; featured?:boolean }
export interface Product { id:string; group:string; cat:string; name:string; price:number; image:string; rating:string; sold:string; flags?:string; pix?:boolean; off?:string }
export interface HelmetOrderItem { produto_id:number; modelo:string; tamanho:string; quantidade:number; image:string }
export const HELMET_PRICE = 68.23;

const ORDER_BUMP_PRODUCTS: Product[] = [
  { id: "jaqueta-norisk-tornado", group: "order-bump", cat: "moto", name: "Jaqueta Norisk Tornado Preto/Cinza", price: 39.92, image: jacketImage, rating: "5.0", sold: "" },
  { id: "narigueira-alta-universal", group: "order-bump", cat: "moto", name: "Narigueira Alta Grande Ajuste Universal Capacete LS2 Norisk", price: 18.68, image: noseGuardImage, rating: "5.0", sold: "" },
  { id: "luva-impermeavel-ndk", group: "order-bump", cat: "moto", name: "Luva Impermeável Moto NDK Sport Térmica com Refletivo", price: 34.15, image: glovesImage, rating: "5.0", sold: "" },
  { id: "fone-capacete-v10", group: "order-bump", cat: "moto", name: "Fone Capacete Moto V10 Resistente à Água Epsilon EPS-2592", price: 22.49, image: headsetImage, rating: "5.0", sold: "" },
  { id: "cavalete-central-universal", group: "order-bump", cat: "moto", name: "Cavalete Central Universal para Motos Cross e Trilha", price: 53.98, image: centerStandImage, rating: "5.0", sold: "" },
  { id: "capa-lona-moto", group: "order-bump", cat: "moto", name: "Capa / Lona para Cobrir Moto Impermeável", price: 42.59, image: motorcycleCoverImage, rating: "5.0", sold: "" },
];

/** Photos per helmet variation, keyed by the file name in src/assets/helmets. */
const VARIATION_PHOTOS=typeof import.meta.glob==="function"
  ? import.meta.glob<{url:string}>("../assets/helmets/*.asset.json",{eager:true,import:"default"})
  : {};
const compact=(v:string):string=>v.normalize("NFKD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]/g,"");
const VARIATIONS=Object.entries(VARIATION_PHOTOS).map(([path,asset])=>{
  const name=(path.split("/").pop()??"").replace(/\.webp\.asset\.json$/,"").replace(/^(capacete-|norisk-)/,"").replace(/soul-ii/,"soulii");
  return {tokens:name.split("-").filter(Boolean),url:asset.url};
});

/** Exact variation photo when every word of its name appears in the chosen model. */
export function variationImageFor(modelo:string):string|undefined {
  const model=compact(modelo);
  let best:{score:number;url:string}|undefined;
  for(const v of VARIATIONS){
    if(!v.tokens.every(t=>model.includes(t))) continue;
    const score=v.tokens.join("").length;
    if(!best||score>best.score) best={score,url:v.url};
  }
  return best?.url;
}

export function helmetImageFor(modelo:string):string {
  const exact=variationImageFor(modelo);
  if(exact) return exact;
  const model=modelo.toLocaleLowerCase("pt-BR");
  if(model.includes("norisk")&&(/soul|vermelh|branc/.test(model))) return helmetImage4;
  if(model.includes("norisk")||model.includes("ff-302")||model.includes("ff302")) return helmetImage2;
  if(/ff[- ]?358/.test(model)) return /roxo|purple|rosa|pink/.test(model)?helmetImage6:helmetImage5;
  if(/vermelh|red/.test(model)) return helmetImage3;
  if(/roxo|purple|rosa|pink/.test(model)) return helmetImage6;
  return helmetImage1;
}

export function parseHelmetOrderItems(value:string|null):HelmetOrderItem[] {
  if(!value) return [];
  try {
    const parsed:unknown=JSON.parse(value);
    if(!Array.isArray(parsed)) return [];
    return parsed.flatMap((entry):HelmetOrderItem[]=>{
      if(!entry||typeof entry!=="object") return [];
      const item=entry as Record<string,unknown>;
      const produto_id=Number(item["produto_id"]);
      const quantidade=Number(item["quantidade"]);
      const modelo=typeof item["modelo"]==="string"?item["modelo"].trim():"";
      const tamanho=typeof item["tamanho"]==="string"?item["tamanho"].trim():String(item["tamanho"]??"").trim();
      if(!Number.isInteger(produto_id)||produto_id<1||!Number.isInteger(quantidade)||quantidade<1||quantidade>100||!modelo||!tamanho) return [];
      return [{produto_id,modelo,tamanho,quantidade,image:helmetImageFor(modelo)}];
    });
  } catch {
    return [];
  }
}
export const KITS: Kit[] = [{"id":"kit1","qty":1,"title":"[SOARFLY] Kit Ferramentas 4 em 1 48Vf","headline":"[SOARFLY] Kit Ferramentas 4 em 1 48Vf","unitsLabel":"Kit completo 4 em 1","pickerLabel":"Kit completo 4 em 1","subtitle":"2 baterias 48Vf 10.0Ah · maleta reforçada","badge":"","badgeTone":"try","price":67.9,"compare":0,"image":productImage,"note":"4 ferramentas sem fio com 2 baterias de íon-lítio 48Vf","dosers":1,"spec":"Martelo rompedor, furadeira/parafusadeira, esmerilhadeira e chave de impacto; 2 baterias 48Vf 10.0Ah, acessórios e maleta reforçada","volume":"Kit completo 4 em 1"}];
export const SHOP: Product[] = [...ORDER_BUMP_PRODUCTS,{"id": "omo-pro", "group": "reco", "cat": "roupa", "name": "Lava Roupas Líquido Profissional Omo Pro 7L", "price": 39.9, "image": "/__l5e/assets-v1/dfe1a861-af9c-4f59-9dc3-6d0a05b3ef4e/lojas--mixmor--omo-pro.webp", "flags": "Full Oficial", "rating": "5.0", "sold": "40mil+ Vendido(s)", "pix": true}, {"id": "omo-white", "group": "reco", "cat": "roupa", "name": "Lava Roupas Líquido Omo White 7L", "price": 39.9, "image": "/__l5e/assets-v1/04906b08-56f8-4e2a-a9f2-8239ab1e2a5b/lojas--mixmor--omo-white.webp", "flags": "Oficial", "rating": "5.0", "sold": "10mil+ Vendido(s)", "pix": true}, {"id": "omo-po", "group": "reco", "cat": "roupa", "name": "OMO em Pó 4kg", "price": 36.95, "image": "/__l5e/assets-v1/4b1a4fe4-acfb-4253-a195-1f553dca0147/lojas--mixmor--omo-po.webp", "flags": "Full Oficial", "rating": "5.0", "sold": "8mil+ Vendido(s)", "pix": true}, {"id": "ola-bebe", "group": "preco", "cat": "casa", "name": "Sabão Líquido Ola Bebê", "price": 25, "image": "/__l5e/assets-v1/6279aacb-5a41-4584-aabb-274bcf9b6c55/lojas--mixmor--ola-bebe.webp", "off": "-59%", "rating": "4.9", "sold": ""}, {"id": "pinho-ori", "group": "preco", "cat": "casa", "name": "Desinfetante Pinho Sol Original", "price": 21.7, "image": "/__l5e/assets-v1/b9d29a8a-d650-4174-8539-60738aae301e/lojas--mixmor--pinho.webp", "off": "-38%", "rating": "4.9", "sold": ""}, {"id": "ola-orig", "group": "preco", "cat": "casa", "name": "Sabão Líquido Ola Original", "price": 25, "image": "/__l5e/assets-v1/0ea074d4-08c8-4f83-91bb-e0423298b1cb/lojas--mixmor--ola-orig.webp", "off": "-51%", "rating": "4.9", "sold": ""}, {"id": "ola-lav", "group": "preco", "cat": "roupa", "name": "Lava Roupas Líquido Ola", "price": 34.7, "image": "/__l5e/assets-v1/81132e2d-da12-4fdc-8cdb-5ac9f64535f3/lojas--mixmor--ola-lav.webp", "off": "-45%", "rating": "4.9", "sold": ""}, {"id": "ola-coco", "group": "preco", "cat": "casa", "name": "Sabão Ola Coco", "price": 34.7, "image": "/__l5e/assets-v1/c3c6a930-26cb-4e7f-8224-253ad00228fb/lojas--mixmor--ola-coco.webp", "off": "-43%", "rating": "4.9", "sold": ""}, {"id": "pinho-cit", "group": "preco", "cat": "casa", "name": "Desinfetante Pinho Sol Citrus", "price": 21.7, "image": "/__l5e/assets-v1/312acee7-8629-42e7-86a6-9aedeea143e4/lojas--mixmor--pinho-cit.webp", "off": "-38%", "rating": "4.9", "sold": ""}, {"id": "colgate", "group": "vendas", "cat": "saude", "name": "Creme Dental Colgate Total", "price": 5.35, "image": "/__l5e/assets-v1/c4636e16-4c28-4b56-acc6-89b82ae554f6/lojas--mixmor--colgate.webp", "off": "-64%", "rating": "4.9", "sold": ""}, {"id": "fio", "group": "vendas", "cat": "saude", "name": "Fio Dental Colgate Total", "price": 11.5, "image": "/__l5e/assets-v1/25594051-5237-4b17-b337-13bc377072eb/lojas--mixmor--fio.webp", "off": "-39%", "rating": "4.9", "sold": ""}, {"id": "escova", "group": "vendas", "cat": "saude", "name": "Escova Dental Elétrica Colgate", "price": 65.79, "image": "/__l5e/assets-v1/6830f3e3-346f-4161-b7f2-f97409679232/lojas--mixmor--escova.webp", "off": "-70%", "rating": "4.9", "sold": ""}, {"id": "valvula", "group": "same", "cat": "casa", "name": "Válvula pump", "price": 28.9, "image": "/__l5e/assets-v1/94b54170-7551-4610-a7fa-060948e82ab3/lojas--mixmor--valvula.webp", "rating": "4.9", "sold": "1mil+ Vendido(s)"}, {"id": "alecrim", "group": "same", "cat": "casa", "name": "Limpador Alecrim", "price": 16.15, "image": "/__l5e/assets-v1/56806b06-528b-4c31-b07b-3fc1f3a0ef30/lojas--mixmor--alecrim.webp", "rating": "4.9", "sold": "214 Vendido(s)"}, {"id": "kit-lav", "group": "same", "cat": "roupa", "name": "Kit Lava Roupas", "price": 54.59, "image": "/__l5e/assets-v1/d3feeee6-4290-4d1e-a94c-0be2a20d3037/lojas--mixmor--kit-lava.webp", "rating": "5.0", "sold": "12 Vendido(s)"}];
export const SHIPPING = [{"id": "free", "name": "Frete Grátis", "days": "Entrega em 10 a 12 dias", "price": 0, "logo": "/images/checkout/ship-full.jpeg"}, {"id": "jadlog", "name": "JADLOG", "days": "Entrega em 2 a 5 dias corridos", "price": 15.9, "logo": "/images/checkout/ship-jadlog.jpeg"}, {"id": "sedex", "name": "SEDEX 12", "days": "Entrega de 12h a 24h", "price": 29.9, "logo": "/images/checkout/ship-sedex.png"}];
export const money = (value:number):string => value.toLocaleString("pt-BR", {style:"currency",currency:"BRL"});
export function couponDiscount(code:string, subtotal:number):number { if(code==="OMO5" && subtotal>=15) return 5; if(code==="PIX7" && subtotal>=50) return 7; return 0; }
export function validCpf(value:string):boolean { const cpf=value.replace(/\D/g, ""); if(cpf.length!==11 || /^(\d)\1+$/.test(cpf)) return false; const digit=(len:number):number=>{let sum=0;for(let i=0;i<len;i++)sum+=Number(cpf[i])*(len+1-i);const rest=(sum*10)%11;return rest===10?0:rest;};return digit(9)===Number(cpf[9])&&digit(10)===Number(cpf[10]); }
