import { createFileRoute } from "@tanstack/react-router";
import { createContext, useContext, useEffect, useRef, useState, type ChangeEvent, type FormEvent, type MouseEvent, type UIEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "@/components/ui/button";
import { Trash2 } from "lucide-react";
import { PixPayment } from "@/components/pix-payment";
import { CheckoutPaymentMethods } from "@/components/checkout-payment-methods";
import { createPixPayment, getPixRateLimit } from "@/lib/pix-payment.functions";
import { PIX_RATE_LIMIT, PIX_RATE_LIMIT_QUERY_KEY, type PixRateLimitState } from "@/lib/pix-rate-limit";
import { PixLimitNotice } from "@/components/pix-limit-notice";
import { orderPageUrl, PAID_CEP_STORAGE_KEY } from "@/lib/order-redirect";
import { pixChargeSchema, validatePixSubmission, type PixCharge, type PixPaymentInput } from "@/lib/pix-payment";
import storeAvatar from "@/assets/branding/ventisol-logo.png.asset.json";

import fullShippingLogo from "@/assets/uploads/36434.jpeg";
import jadlogShippingLogo from "@/assets/uploads/36435.jpeg";
import sedexShippingLogo from "@/assets/uploads/36436.png";
import { cn } from "@/lib/utils";
import { TRACKING_KEYS, trackingFromSearch, type TrackingParameters } from "@/lib/utmify";

const TRACKING_STORAGE_KEY = "soarfly.utms";
const TRACKING_COOKIE_MAX_AGE = 60 * 60 * 24 * 30;

function cleanTracking(value: unknown): Partial<TrackingParameters> {
  if (!value || typeof value !== "object") return {};
  const source = value as Record<string, unknown>;
  const cleaned: Partial<TrackingParameters> = {};
  for (const key of TRACKING_KEYS) {
    const item = source[key];
    if (typeof item === "string" && item.trim()) cleaned[key] = item.trim().slice(0, 500);
  }
  return cleaned;
}

/** Reads both the checkout snapshot and attribution cookies set by tracking scripts. */
function trackingFromCookies(): Partial<TrackingParameters> {
  if (typeof document === "undefined") return {};
  const cookies = new Map<string, string>();
  for (const part of document.cookie.split(";")) {
    const separator = part.indexOf("=");
    if (separator < 0) continue;
    cookies.set(part.slice(0, separator).trim(), part.slice(separator + 1).trim());
  }

  const decode = (value: string) => {
    try {
      return decodeURIComponent(value);
    } catch {
      return value;
    }
  };

  let saved: Partial<TrackingParameters> = {};
  const snapshot = cookies.get(TRACKING_STORAGE_KEY);
  if (snapshot) {
    try {
      saved = cleanTracking(JSON.parse(decode(snapshot)));
    } catch {
      // Ignore a malformed cookie and continue with individual attribution cookies.
    }
  }

  const fromScripts: Partial<TrackingParameters> = {};
  for (const key of TRACKING_KEYS) {
    const value = cookies.get(key);
    if (value) fromScripts[key] = decode(value).trim().slice(0, 500);
  }
  return { ...saved, ...fromScripts };
}

/** Captures URL, referrer, and tracking-cookie values and keeps them with the Pix order. */
function captureTracking(): Partial<TrackingParameters> {
  if (typeof window === "undefined") return {};

  let saved: Partial<TrackingParameters> = {};
  try {
    saved = cleanTracking(JSON.parse(sessionStorage.getItem(TRACKING_STORAGE_KEY) ?? "{}"));
  } catch {
    // Storage may be unavailable; URL and cookie capture can still proceed.
  }

  let persistent: Partial<TrackingParameters> = {};
  try {
    persistent = cleanTracking(JSON.parse(localStorage.getItem(TRACKING_STORAGE_KEY) ?? "{}"));
  } catch {
    // Cookies, session storage and the current URL still work if storage is blocked.
  }

  let referrer: Partial<TrackingParameters> = {};
  try {
    if (document.referrer) referrer = trackingFromSearch(new URL(document.referrer).search);
  } catch {
    // Ignore an invalid referrer.
  }

  const merged = {
    ...persistent,
    ...trackingFromCookies(),
    ...saved,
    ...referrer,
    ...trackingFromSearch(window.location.search),
  };
  if (Object.keys(merged).length === 0) return merged;

  const serialized = JSON.stringify(merged);
  try { localStorage.setItem(TRACKING_STORAGE_KEY, serialized); } catch { /* Attribution never blocks checkout. */ }
  try {
    sessionStorage.setItem(TRACKING_STORAGE_KEY, serialized);
  } catch {
    // The cookie and the current URL remain available if session storage is blocked.
  }
  try {
    const secure = window.location.protocol === "https:" ? "; Secure" : "";
    document.cookie = `${TRACKING_STORAGE_KEY}=${encodeURIComponent(serialized)}; Max-Age=${TRACKING_COOKIE_MAX_AGE}; Path=/; SameSite=Lax${secure}`;
  } catch {
    // Tracking persistence must never interrupt checkout.
  }

  try {
    const url = new URL(window.location.href);
    for (const key of TRACKING_KEYS) {
      const value = merged[key];
      if (typeof value === "string" && value.trim()) url.searchParams.set(key, value);
    }
    window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
  } catch {
    // Keep the captured snapshot even if the address bar cannot be updated.
  }
  return merged;
}

// The initial head script keeps landing attribution; capture again after hydration.
import { KITS, SHOP, SHIPPING, kitFromSearch, catalogPrice, couponDiscount, money, parseOrderItems, validCpf, type OrderItem, type Product } from "@/lib/storefront-data";

// The storefront's home page lives on its own domain, so the checkout's first
// "back" control leaves the app instead of closing the panel.
const STORE_HOME_URL = "https://asxcapacetes.site/asx";

export const Route = createFileRoute("/")({
 head:()=>({meta:[{title:"Ventisol | Checkout"},{name:"description",content:"Escolha a voltagem do climatizador Ventisol e complete seu pedido."},{property:"og:title",content:"Ventisol | Checkout"},{property:"og:description",content:"Escolha a voltagem do climatizador Ventisol e complete seu pedido."},{property:"og:type",content:"website"},{name:"twitter:card",content:"summary_large_image"}],links:[{rel:"stylesheet",href:"https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap"}]}),
 component:Storefront,
});
type Panel = "kit"|"cart"|"checkout"|"chat"|"protect"|"search"|"coupon"|"photo"|null;
interface ChatMessage {id:number; role:"user"|"assistant"; text:string}
import { formatCep, lookupCep } from "@/lib/cep";
const digits=(value:string):string=>value.replace(/\D/g,"");

function useStore(){
 useEffect(()=>{captureTracking();},[]);
 const [panel,setPanel]=useState<Panel>("checkout");const [kitId,setKitId]=useState("kit1");const [pick,setPick]=useState("");
 const [selectedItems,setSelectedItems]=useState<OrderItem[]>([]);
 useEffect(()=>{const params=new URLSearchParams(window.location.search);const kit=kitFromSearch(params);if(kit)setKitId(kit.id);},[]);
 const [qty,setQty]=useState(1);const [inCart,setInCart]=useState(true);const [coupon,setCoupon]=useState("");
 const [shopQty,setShopQty]=useState<Record<string,number>>({});const [jacketSize,setJacketSize]=useState<"P"|"M"|"G"|"GG"|null>(null);const [jacketSizeOpen,setJacketSizeOpen]=useState(false);const [shopOpen,setShopOpen]=useState(false);const [shopTab,setShopTab]=useState("comprar");const [category,setCategory]=useState("");
 const [search,setSearch]=useState("");const [saved,setSaved]=useState(false);const [following,setFollowing]=useState(false);const [live,setLive]=useState(false);
 const [step,setStep]=useState(1);const [shipping,setShipping]=useState("free");const [fields,setFields]=useState<Record<string,string>>({});const [errors,setErrors]=useState<Record<string,string>>({});const [formError,setFormError]=useState("");const [charge,setCharge]=useState<PixCharge|null>(null);
 const [photo,setPhoto]=useState("");const [gallery,setGallery]=useState(0);const galleryRef=useRef<HTMLDivElement>(null);const shellRef=useRef<HTMLDivElement>(null);const lastFocus=useRef<HTMLElement|null>(null);
 const [chatInput,setChatInput]=useState("");const [chatMenu,setChatMenu]=useState("root");const [messages,setMessages]=useState<ChatMessage[]>([{id:0,role:"assistant",text:"Olá! Como posso ajudar? Escolha um assunto abaixo."}]);
 useEffect(()=>{const params=new URLSearchParams(window.location.search);const raw=params.get("itens")??params.get("items");if(!raw)return;try{const items=parseOrderItems(raw);setSelectedItems(items);setInCart(false);}catch{setSelectedItems([]);setInCart(false);setFormError("Não foi possível carregar o carrinho recebido. Confira os produtos e tente novamente pela loja.");}},[]);
 const kit=KITS.find(k=>k.id===kitId)??KITS[0];if(!kit)throw new Error("Catálogo indisponível");
 const extras=SHOP.filter(p=>(shopQty[p.id]??0)>0);const subtotal=(selectedItems.length?selectedItems.reduce((sum,item)=>sum+item.quantidade*item.price,0):(inCart?kit.price*qty:0))+extras.reduce((sum,p)=>sum+p.price*(shopQty[p.id]??0),0);
 const pricingReady=(!inCart||kit.price>0)&&selectedItems.every(item=>item.price>0)&&extras.every(item=>item.price>0);
 const count=(selectedItems.length?selectedItems.reduce((sum,item)=>sum+item.quantidade,0):(inCart?kit.qty*qty:0))+extras.reduce((sum,p)=>sum+(shopQty[p.id]??0),0);const total=Math.max(0,subtotal-couponDiscount(coupon,subtotal))+(SHIPPING.find(s=>s.id===shipping)?.price??0);
 const [seconds,setSeconds]=useState(540);useEffect(()=>{const timer=setInterval(()=>setSeconds(s=>Math.max(0,s-1)),1000);return()=>clearInterval(timer)},[]);
 const clock=`00:${String(Math.floor(seconds/60)).padStart(2,"0")}:${String(seconds%60).padStart(2,"0")}`;
 const lastCep=useRef("");
 const cep=useMutation({mutationFn:lookupCep,onSuccess:(data,value)=>{if(digits(fieldsRef.current["cep"]??"")!==digits(value))return;if(!data){setErrors(e=>({...e,cep:"CEP não encontrado. Confira ou preencha o endereço."}));return;}setErrors(e=>({...e,cep:"",street:"",neighborhood:"",city:"",state:""}));setFields(f=>({...f,street:data.street||f['street']||"",neighborhood:data.neighborhood||f['neighborhood']||"",city:data.city||f['city']||"",state:data.state||f['state']||""}));},onError:(_e,value)=>{lastCep.current="";if(digits(fieldsRef.current["cep"]??"")===digits(value))setErrors(e=>({...e,cep:"Não foi possível consultar o CEP agora. Preencha o endereço manualmente."}));}});
 const fieldsRef=useRef(fields);fieldsRef.current=fields;
 function requestCep(value:string){const d=digits(value);if(d.length!==8||d===lastCep.current)return;lastCep.current=d;cep.mutate(d);}
 function onFieldChange(e:ChangeEvent<HTMLInputElement>){const {id}=e.target;const value=id==="cep"?formatCep(e.target.value):e.target.value;setFields(f=>({...f,[id]:value}));setErrors(v=>({...v,[id]:""}));if(id==="cep"){if(digits(value).length<8)lastCep.current="";requestCep(value);}}
 function onFieldBlur(e:ChangeEvent<HTMLInputElement>){if(e.target.id==="cep")requestCep(e.target.value);}
 function validateIdentity():boolean{const next:Record<string,string>={};if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fields['email']??""))next['email']="E-mail inválido.";if(digits(fields['phone']??"").length<10)next['phone']="Telefone incompleto.";if(!(fields['name']??"").trim())next['name']="Informe o nome.";if(!validCpf(fields['cpf']??""))next['cpf']="CPF inválido. Verifique os números digitados.";setErrors(next);return Object.keys(next).length===0;}
 const createCharge=useServerFn(createPixPayment);const paymentLock=useRef(false);
 // The server decides the limit; this only mirrors it so the button is blocked before a new attempt.
 const queryClient=useQueryClient();const fetchRateLimit=useServerFn(getPixRateLimit);
 const rateLimit=useQuery({queryKey:PIX_RATE_LIMIT_QUERY_KEY,queryFn:()=>fetchRateLimit(),retry:false,staleTime:0});
 const pixBlocked=rateLimit.data?.blocked===true;
 const payment=useMutation({retry:false,mutationFn:(input:PixPaymentInput)=>createCharge({data:input}),onSuccess:(result)=>{if(result.ok){captureTracking();setCharge(result.charge);sessionStorage.setItem("ceiling-fan.pix-charge",JSON.stringify(result.charge));sessionStorage.setItem(PAID_CEP_STORAGE_KEY,digits(fieldsRef.current["cep"]??""));sessionStorage.setItem("soarfly.pix-lead",JSON.stringify(fieldsRef.current));setFormError("");setStep(3);void queryClient.invalidateQueries({queryKey:PIX_RATE_LIMIT_QUERY_KEY});}else if(result.code==="rate_limited"){setFormError("");queryClient.setQueryData<PixRateLimitState>(PIX_RATE_LIMIT_QUERY_KEY,{limit:PIX_RATE_LIMIT,used:PIX_RATE_LIMIT,blocked:true});}else setFormError(result.error);},onError:()=>setFormError("Não foi possível gerar o Pix. Revise os dados informados; se estiverem corretos, verifique sua conta Pagap antes de tentar novamente."),onSettled:()=>{paymentLock.current=false;}});
 useEffect(()=>{captureTracking();},[]);
 useEffect(()=>{try{const params=new URLSearchParams(window.location.search);if(selectedItems.length||parseOrderItems(params.get("itens")??params.get("items")).length){sessionStorage.removeItem("ceiling-fan.pix-charge");return;}const saved=sessionStorage.getItem("ceiling-fan.pix-charge");if(!saved)return;const parsed=pixChargeSchema.safeParse(JSON.parse(saved));if(parsed.success){setCharge(parsed.data);setStep(3);}else sessionStorage.removeItem("ceiling-fan.pix-charge");}catch{sessionStorage.removeItem("ceiling-fan.pix-charge");}},[selectedItems.length]);
 // After Pagap confirms the payment, hand the delivery CEP to /pedido through the URL.
 function goToOrderPage(){let paidCep=digits(fieldsRef.current["cep"]??"");let leadFields=fieldsRef.current;try{const savedFields=JSON.parse(sessionStorage.getItem("soarfly.pix-lead")??"{}");if(savedFields&&typeof savedFields==="object")leadFields={...(savedFields as Record<string,string>),...leadFields};if(paidCep.length!==8)paidCep=digits(sessionStorage.getItem(PAID_CEP_STORAGE_KEY)??"");sessionStorage.removeItem("ceiling-fan.pix-charge");sessionStorage.removeItem(PAID_CEP_STORAGE_KEY);sessionStorage.removeItem("soarfly.pix-lead");}catch{/* storage unavailable: use the fields still in checkout */}window.location.assign(orderPageUrl(paidCep,captureTracking(),{name:leadFields["name"]??"",document:leadFields["cpf"]??"",email:leadFields["email"]??"",phone:leadFields["phone"]??"",address:leadFields["street"]??"",addressNumber:leadFields["number"]??"",complement:leadFields["complement"]??"",neighborhood:leadFields["neighborhood"]??"",city:leadFields["city"]??"",state:leadFields["state"]??""}));}
 function backFromPayment(){sessionStorage.removeItem("ceiling-fan.pix-charge");setCharge(null);setStep(2);}
 function onSubmit(e:FormEvent<HTMLFormElement>){
  e.preventDefault();
  if(e.currentTarget.id==="omo-chat-form"){if(chatInput.trim())reply(chatInput);setChatInput("");return;}

  if(pixBlocked)return;
  const tracking = captureTracking();
  if(!validateIdentity()){setStep(1);return;}
  const next:Record<string,string>={};
  for(const id of ['cep','street','number','neighborhood','city','state'])if(!(fields[id]??"").trim())next[id]="Preencha este campo.";
  if(digits(fields['cep']??"").length!==8)next['cep']="CEP deve ter 8 dígitos.";
  setErrors(next);
  if(Object.keys(next).length>0||count===0||payment.isPending||paymentLock.current)return;
  const input:PixPaymentInput={customerName:fields['name']??"",customerDocument:fields['cpf']??"",customerEmail:fields['email']??"",customerPhone:fields['phone']??"",postalCode:fields['cep']??"",address:fields['street']??"",addressNumber:fields['number']??"",complement:fields['complement']??"",neighborhood:fields['neighborhood']??"",city:fields['city']??"",state:fields['state']??"",includeKit:selectedItems.length===0&&inCart,kitId,kitQuantity:qty,extras:extras.map(item=>({id:item.id,quantity:shopQty[item.id]??1,...(item.id==="jaqueta-norisk-tornado"&&jacketSize?{size:jacketSize}:{})})),bumpSelected:false,coupon,shippingId:shipping,orderItems:selectedItems.map(({produto_id,tamanho,quantidade})=>({produto_id,tamanho,quantidade})),helmetItems:[],tracking,rawQuery:window.location.search.replace(/^\?/,"")};
  const validation=validatePixSubmission(input);
  if(!validation.success){
   setErrors(validation.errors);
   if(['name','cpf','email','phone'].some(id=>validation.errors[id]))setStep(1);
   setFormError(validation.errors['form']??"Revise os campos destacados para gerar o Pix.");
   return;
  }
  if(!pricingReady){setFormError("Os valores dos produtos ainda não foram configurados. O pagamento estará disponível após a confirmação dos preços.");return;}
  paymentLock.current=true;setFormError("");payment.mutate(validation.data);
 }
 function reply(text:string){const answer=CHAT_REPLIES[text]??(/frete|entrega|prazo/i.test(text)?CHAT_REPLIES['Quanto tempo leva para chegar?']: /pix|pagamento/i.test(text)?"Preencha a identificação e o endereço para gerar uma cobrança Pix real. A tela avisa quando o banco confirmar o pagamento.":CHAT_REPLIES['O que vem em cada kit?'])??"Escolha um dos assuntos para saber mais.";setMessages(m=>[...m,{id:m.length,role:"user",text},{id:m.length+1,role:"assistant",text:answer}]);}
 function onGalleryScroll(e:UIEvent<HTMLDivElement>){const el=e.currentTarget;if(el.clientWidth)setGallery(Math.round(el.scrollLeft/el.clientWidth));}
 function open(value:Panel){lastFocus.current=document.activeElement instanceof HTMLElement?document.activeElement:null;setPanel(value);}
 function onClick(e:MouseEvent<HTMLDivElement>){
  if(!(e.target instanceof Element))return;const el=e.target.closest<HTMLElement>('button,[data-close-cart],[data-close-picker],[data-photo]');if(!el)return;const d=el.dataset;
  if(el.matches('.gallery-arrow')){const next=(gallery+(el.matches('.gallery-arrow-next')?1:-1)+4)%4;galleryRef.current?.scrollTo({left:next*(galleryRef.current.clientWidth??0),behavior:"smooth"});return;}
  if('closeSheet'in d||'closeCart'in d||'closePicker'in d||'closeSearch'in d){setPanel(null);return;}
  if('openSheet'in d){open(d['openSheet']==='chat-sheet'?"chat":d['openSheet']==='protect-sheet'?"protect":"coupon");return;}
  if('photo'in d){setPhoto(d['photo']??"");open("photo");return;}
  if('openSearch'in d){open("search");return;}
  if('openShop'in d){setShopOpen(true);return;}if('closeShop'in d){setShopOpen(false);return;}if(el.matches('.shp-back')){window.location.assign(STORE_HOME_URL);return;}
  if('shopTab'in d){setShopTab(d['shopTab']??"comprar");return;}if('shopCat'in d){setCategory(d['shopCat']??"");setShopTab("produtos");return;}
  if('orderBumpSize'in d){const size=d['orderBumpSize'];if(size==="P"||size==="M"||size==="G"||size==="GG"){setJacketSize(size);setShopQty(q=>({...q,"jaqueta-norisk-tornado":1}));}return;}
  if('orderBumpToggle'in d){const id=d['orderBumpToggle'];if(id==="jaqueta-norisk-tornado"){if((shopQty[id]??0)>0){setShopQty(q=>({...q,[id]:0}));setJacketSize(null);setJacketSizeOpen(false);}else{setJacketSize("G");setShopQty(q=>({...q,[id]:1}));setJacketSizeOpen(false);}}else if(id)setShopQty(q=>({...q,[id]:(q[id]??0)>0?0:1}));return;}
  if('shopAdd'in d){const id=d['shopAdd'];if(id)setShopQty(q=>({...q,[id]:(q[id]??0)+1}));return;}
  if('shopRemove'in d){const id=d['shopRemove'];if(id)setShopQty(q=>({...q,[id]:Math.max(0,(q[id]??0)-1)}));return;}
  if('removeHelmet'in d){removeHelmet(Number(d['removeHelmet']));return;}
  if('removeKit'in d){removeKit();return;}
  if('removeExtra'in d){const id=d['removeExtra'];if(id)removeExtra(id);return;}
  if('shopFollow'in d){setFollowing(v=>!v);return;}if('shopLive'in d){setLive(v=>!v);return;}
  if('openCart'in d){open("cart");return;}
  if('buyNow'in d||'openKits'in d||'addCart'in d){setPick("");open("kit");return;}
  if('pick'in d){setPick(d['pick']??"");return;}
  if('confirmKit'in d){if(!pick)return;setKitId(pick);setInCart(true);setStep(1);open("checkout");return;}
  if('kit'in d){if(KITS.some(kit=>kit.id===d['kit']))setKitId(d['kit']??"kit1");return;}if('qty'in d){setQty(q=>Math.max(1,q+Number(d['qty'])));return;}
  if('coupon'in d){if(d['coupon']==='PROMO15')return;setCoupon(d['coupon']??"");return;}
  if('save'in d||el.matches('.shp-heart')){setSaved(v=>!v);return;}

  if('goCheckout'in d||'shopBuy'in d){if(count===0){setPick("");open("kit");return;}setStep(1);open("checkout");return;}
  if('ckNext'in d){if(validateIdentity())setStep(2);return;}if('ckBack'in d){setStep(Number(d['ckBack']));return;}
  if('closeCheckout'in d){if(step>1){setStep(step-1);return;}window.location.assign(STORE_HOME_URL);return;}if('changeProduct'in d){open("cart");return;}
  if('ship'in d){setShipping(d['ship']??"free");return;}
  if('chatMenu'in d){setChatMenu(d['chatMenu']??"root");return;}if('chatReply'in d){reply(d['chatReply']??"");return;}
  if('star'in d){setReviewFilter(d['star']??"all");setReviewPage(0);return;}if('reviewPage'in d){setReviewPage(p=>Math.max(0,Math.min(5,p+Number(d['reviewPage']))));return;}if('helpful'in d){const id=d['helpful'];if(id)setHelpful(v=>({...v,[id]:!v[id]}));return;}
 }
 const [reviewFilter,setReviewFilter]=useState("all");const [reviewPage,setReviewPage]=useState(0);const [helpful,setHelpful]=useState<Record<string,boolean>>({});
 useEffect(()=>{const parent=shellRef.current;if(!parent)return;const previous=document.body.style.overflow;document.body.style.overflow=panel?"hidden":"";const target=panel?parent.querySelector<HTMLElement>(`#${({kit:'kit-picker',cart:'cart-drawer',checkout:'checkout',chat:'chat-sheet',protect:'protect-sheet',search:'shp-find',coupon:'coupon-sheet',photo:'photo-sheet'})[panel]}`):null;const focusables=()=>Array.from(target?.querySelectorAll<HTMLElement>('button:not([disabled]),input,summary,[tabindex="0"]')??[]).filter(el=>el.getClientRects().length>0);focusables()[0]?.focus();function key(e:KeyboardEvent){if(e.key==='Escape'){setPanel(null);return;}if(e.key==='Tab'&&target){const list=focusables();const first=list[0],last=list.at(-1);if(e.shiftKey&&document.activeElement===first){e.preventDefault();last?.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus();}}}parent.addEventListener('keydown',key);return()=>{document.body.style.overflow=previous;parent.removeEventListener('keydown',key);lastFocus.current?.focus();};},[panel]);
 function changeItemQty(index:number,delta:number){setSelectedItems(items=>items.map((item,i)=>i===index?{...item,quantidade:Math.min(20,Math.max(1,item.quantidade+delta))}:item));}
 function removeHelmet(index:number){
  const remaining=selectedItems.filter((_,i)=>i!==index);
  setSelectedItems(remaining);
  if(!remaining.length){
   setInCart(false);
   if(extras.length===0)window.location.assign(STORE_HOME_URL);
  }
 }
 function removeKit(){
  setInCart(false);
  if(!selectedItems.length&&extras.length===0)window.location.assign(STORE_HOME_URL);
 }
 function removeExtra(id:string){
  setShopQty(q=>({...q,[id]:0}));
  if(id==="jaqueta-norisk-tornado"){setJacketSize(null);setJacketSizeOpen(false);}
  if(!selectedItems.length&&!inCart&&extras.every(item=>item.id===id))window.location.assign(STORE_HOME_URL);
 }

 return {pricingReady,changeItemQty,panel,setPanel,kitId,kit,pick,qty,inCart,coupon,shopQty,jacketSize,jacketSizeOpen,shopOpen,shopTab,category,search,setSearch,saved,following,live,step,setStep,shipping,fields,errors,formError,pixBlocked,charge,payment,backFromPayment,goToOrderPage,photo,gallery,galleryRef,shellRef,chatInput,setChatInput,chatMenu,messages,extras,count,total,clock,cep,onFieldChange,onFieldBlur,onSubmit,onGalleryScroll,onClick,reviewFilter,reviewPage,helpful,selectedItems};
}
type StoreState=ReturnType<typeof useStore>;
const StoreContext=createContext<StoreState|null>(null);
function useStoreContext():StoreState{const ctx=useContext(StoreContext);if(!ctx)throw new Error("Storefront context missing");return ctx;}
export function Storefront(){const ctx=useStore();return <StoreContext.Provider value={ctx}><div className={cn("source-storefront","checkout-only",ctx.shopOpen&&"source-shop-open")} ref={ctx.shellRef} onClick={ctx.onClick}><SourceMarkup /></div></StoreContext.Provider>;}
function ProductCard({item}:{item:Product}){const ctx=useStoreContext();return <article className="mx-card" data-cat={item.cat}><div className="mx-photo">{item.off&&<i className="mx-off">{item.off}</i>}<img src={item.image} alt={item.name} loading="lazy"/><Button variant="source" size="source" className="mx-plus" data-shop-add={item.id} aria-label={`Adicionar ${item.name}`}><span>+</span>{(ctx.shopQty[item.id]??0)>0&&<b>{ctx.shopQty[item.id]}</b>}</Button></div>{item.flags&&<span className="mx-flags">{item.flags}</span>}<p>{item.name}</p><strong>{money(item.price)}{item.pix&&<small> no Pix</small>}</strong><em><u>★ {item.rating}</u>{item.sold&&` | ${item.sold}`}</em></article>;}
function ProductGrid({group}:{group:string}){const ctx=useStoreContext();return <>{SHOP.filter(p=>p.group!=="order-bump"&&(group==='all'||p.group===group)&&(group!=='all'||!ctx.category||p.cat===ctx.category)).map(item=><ProductCard key={item.id} item={item}/>)}</>;}
function SearchResults(){const ctx=useStoreContext();const results=SHOP.filter(p=>p.group!=="order-bump"&&p.name.toLowerCase().includes(ctx.search.toLowerCase()));return <div className="mx-grid source-search-results">{results.length?results.map(item=><ProductCard key={item.id} item={item}/>):<p>Nenhum produto encontrado.</p>}</div>;}
function CartItems(){const ctx=useStoreContext();return <>{ctx.selectedItems.map((item,index)=><div className="sku-top source-extra-item" key={`${item.produto_id}-${index}`}>{item.image&&<img src={item.image} alt={item.modelo}/>}<div><strong>{item.modelo}</strong><p className="sku-return">Tamanho {item.tamanho} · Produto #{item.produto_id}</p><p className="sku-price">{item.compare&&<del className="mr-1 text-xs font-normal text-muted-foreground">{money(item.compare*item.quantidade)}</del>}{money(item.price*item.quantidade)}</p></div><div className="sku-qty"><Button type="button" variant="source" size="source" aria-label={`Diminuir quantidade de ${item.modelo}`} disabled={item.quantidade<=1} onClick={()=>ctx.changeItemQty(index,-1)}>−</Button><b>{item.quantidade}</b><Button type="button" variant="source" size="source" aria-label={`Aumentar quantidade de ${item.modelo}`} onClick={()=>ctx.changeItemQty(index,1)}>+</Button><Button type="button" variant="source" size="source" className="source-remove-item" aria-label={`Remover ${item.modelo}`} data-remove-helmet={index}><Trash2 size={16} aria-hidden="true" /></Button></div></div>)}{!ctx.selectedItems.length&&ctx.inCart&&<div className="sku-top"><img src={ctx.kit.image} alt={ctx.kit.title} width={80} height={80} fetchPriority="high"/><div><p className="sku-return">{ctx.kit.subtitle}</p><p className="sku-price">{ctx.kit.price>0?money(ctx.kit.price*ctx.qty):"Valor a confirmar"}</p>{ctx.kit.compare>ctx.kit.price&&<p className="sku-was"><s>{money(ctx.kit.compare*ctx.qty)}</s></p>}</div><div className="sku-qty"><Button variant="source" size="source" data-qty="-1" aria-label="Diminuir">−</Button><b>{ctx.qty}</b><Button variant="source" size="source" data-qty="1" aria-label="Aumentar">+</Button><Button type="button" variant="source" size="source" className="source-remove-item" aria-label={`Remover ${ctx.kit.title}`} data-remove-kit><Trash2 size={16} aria-hidden="true" /></Button></div></div>}{ctx.extras.map(p=><div className="sku-top source-extra-item" key={p.id}><img src={p.image} alt={p.name}/><div><strong>{p.name}</strong>{p.id==="jaqueta-norisk-tornado"&&ctx.jacketSize&&<p className="sku-return">Tamanho {ctx.jacketSize}</p>}<p className="sku-price">{catalogPrice(p.price,ctx.shopQty[p.id]??0)}</p></div><div className="sku-qty"><Button variant="source" size="source" data-shop-remove={p.id} aria-label={`Diminuir quantidade de ${p.name}`}>−</Button><b>{ctx.shopQty[p.id]}</b><Button variant="source" size="source" data-shop-add={p.id} aria-label={`Aumentar quantidade de ${p.name}`}>+</Button><Button type="button" variant="source" size="source" className="source-remove-item" aria-label={`Remover ${p.name}`} data-remove-extra={p.id}><Trash2 size={16} aria-hidden="true" /></Button></div></div>)}</>;}
function CartBody(){const ctx=useStoreContext();if(!ctx.count)return <div className="cart-empty"><h2 id="cart-title">Sua sacola está vazia</h2><p>Escolha a voltagem do climatizador para continuar.</p><Button variant="source" size="source" className="drawer-cta" data-open-kits="buy">Ver ofertas</Button></div>;return <><h2 className="sku-title" id="cart-title">{ctx.selectedItems.length?'Sua sacola':ctx.inCart?ctx.kit.headline:'Sua sacola'}</h2><CartItems/><div className="sku-ship"><span>Entrega em 10 a 12 dias</span><b className="source-free-text">Grátis</b></div>{!ctx.selectedItems.length&&<><p className="sku-pick">Escolha a voltagem do climatizador</p><div className="sku-thumbs">{KITS.map(k=><Button key={k.id} variant="source" size="source" className={cn(ctx.kitId===k.id&&'on')} data-kit={k.id}><img src={k.image} alt=""/><span>{k.unitsLabel}</span></Button>)}</div></>}</>;}
function CartFooter(){const ctx=useStoreContext();if(!ctx.count)return null;return <><div className="sku-total"><span>Total ({ctx.count} itens)</span><b>{money(ctx.total)}</b></div><Button variant="source" size="source" className="drawer-cta" data-go-checkout>Comprar agora</Button></>;}
function CheckoutSummary({receiptOnly=false}:{receiptOnly?:boolean}){const carouselRef=useRef<HTMLDivElement>(null);
 function advanceOrderBumps(){
  const carousel=carouselRef.current;
  const first=carousel?.firstElementChild;
  if(!carousel||!(first instanceof HTMLElement))return;
  const gap=parseFloat(getComputedStyle(carousel).columnGap)||0;
  const maximum=carousel.scrollWidth-carousel.clientWidth;
  const next=carousel.scrollLeft>=maximum-2?0:Math.min(maximum,carousel.scrollLeft+first.offsetWidth+gap);
  carousel.scrollTo({left:next,behavior:window.matchMedia("(prefers-reduced-motion: reduce)").matches?"instant":"smooth"});
 }
 const ctx=useStoreContext();const subtotal=(ctx.selectedItems.length?ctx.selectedItems.reduce((sum,item)=>sum+item.quantidade*item.price,0):(ctx.inCart?ctx.kit.price*ctx.qty:0))+ctx.extras.reduce((sum,p)=>sum+p.price*(ctx.shopQty[p.id]??0),0);const listSubtotal=(ctx.inCart&&!ctx.selectedItems.length?Math.max(ctx.kit.compare,ctx.kit.price)*ctx.qty:0)+ctx.extras.reduce((sum,p)=>sum+Math.max(p.compare??p.price,p.price)*(ctx.shopQty[p.id]??0),0)+ctx.selectedItems.reduce((sum,item)=>sum+Math.max(item.compare??item.price,item.price)*item.quantidade,0);const totalDiscount=Math.max(0,listSubtotal-subtotal)+couponDiscount(ctx.coupon,subtotal);const shippingOption=SHIPPING.find(s=>s.id===ctx.shipping);return <div className={cn("source-order-summary",receiptOnly&&"source-order-receipt")}><div className="source-summary-heading">{!receiptOnly&&<svg className="source-cart-heading-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 7h12l-1 13H7L6 7Z"></path><path d="M9 7a3 3 0 0 1 6 0"></path></svg>}<strong>{receiptOnly?"Resumo do pedido":"Seu carrinho"}</strong>{!receiptOnly&&<><span>{ctx.count}</span><b aria-hidden="true">⌃</b></>}</div>{ctx.selectedItems.map((item,index)=><div className="source-checkout-item" key={`${item.produto_id}-${index}`}>{item.image&&<img src={item.image} alt={item.modelo}/>}<div className="source-checkout-item-copy"><strong>{item.modelo}</strong><small>Tamanho {item.tamanho} · Produto #{item.produto_id}</small><small>{item.quantidade} unidade{item.quantidade===1?"":"s"}</small><b className="source-checkout-prices">{item.compare&&<del>{money(item.compare*item.quantidade)}</del>}<span>{money(item.price*item.quantidade)}</span></b></div><div className={cn("sku-qty",receiptOnly&&"source-receipt-qty")}><Button type="button" variant="source" size="source" aria-label={`Diminuir quantidade de ${item.modelo}`} disabled={item.quantidade<=1} onClick={()=>ctx.changeItemQty(index,-1)}>−</Button><b>{item.quantidade}</b><Button type="button" variant="source" size="source" aria-label={`Aumentar quantidade de ${item.modelo}`} onClick={()=>ctx.changeItemQty(index,1)}>+</Button><Button type="button" variant="source" size="source" className="source-remove-item" aria-label={`Remover ${item.modelo}`} data-remove-helmet={index}><Trash2 size={16} aria-hidden="true" /></Button></div></div>)}{!ctx.selectedItems.length&&ctx.inCart&&<div className="source-checkout-item"><img src={ctx.kit.image} alt={ctx.kit.title} width={80} height={80} fetchPriority="high"/><div className="source-checkout-item-copy"><strong>{ctx.kit.title}</strong><small>{ctx.kit.subtitle}</small>{!receiptOnly&&<div className="source-fan-variants" role="group" aria-label="Voltagem do climatizador">{KITS.map(variant=><Button key={variant.id} type="button" variant="source" size="source" data-kit={variant.id} aria-pressed={ctx.kitId===variant.id} className={cn("source-fan-variant",ctx.kitId===variant.id&&"is-selected")}>{variant.subtitle}</Button>)}</div>}<small>{ctx.qty} unidade{ctx.qty===1?"":"s"}</small><b>{ctx.kit.compare>ctx.kit.price&&<del className="mr-1 text-xs font-normal text-muted-foreground">{money(ctx.kit.compare*ctx.qty)}</del>}{catalogPrice(ctx.kit.price,ctx.qty)}</b></div><div className={cn("sku-qty",receiptOnly&&"source-receipt-qty")}><Button variant="source" size="source" data-qty="-1" aria-label="Diminuir quantidade">−</Button><b>{ctx.qty}</b><Button variant="source" size="source" data-qty="1" aria-label="Aumentar quantidade">+</Button><Button type="button" variant="source" size="source" className="source-remove-item" aria-label={`Remover ${ctx.kit.title}`} data-remove-kit><Trash2 size={16} aria-hidden="true" /></Button></div></div>}{ctx.extras.map(p=><div className="source-checkout-item" key={p.id}><img src={p.image} alt={p.name}/><div className="source-checkout-item-copy"><strong>{p.name}</strong>{p.id==="jaqueta-norisk-tornado"&&ctx.jacketSize&&<small>Tamanho {ctx.jacketSize}</small>}{p.compare&&<del className="source-order-original-price">{money(p.compare*(ctx.shopQty[p.id]??0))}</del>}<b>{catalogPrice(p.price,ctx.shopQty[p.id]??0)}</b></div><div className={cn("sku-qty",receiptOnly&&"source-receipt-qty")}><Button type="button" variant="source" size="source" data-shop-remove={p.id} aria-label={`Diminuir quantidade de ${p.name}`}>−</Button><b>{ctx.shopQty[p.id]}</b><Button type="button" variant="source" size="source" data-shop-add={p.id} aria-label={`Aumentar quantidade de ${p.name}`}>+</Button><Button type="button" variant="source" size="source" className="source-remove-item" aria-label={`Remover ${p.name}`} data-remove-extra={p.id}><Trash2 size={16} aria-hidden="true" /></Button></div></div>)}<section className="source-order-recommendations" aria-labelledby="source-order-recommendations-title"><header className="source-order-recommendations-head"><h3 id="source-order-recommendations-title">Complete seu pedido</h3><button type="button" className="source-order-advance" aria-label="Ver próximas ofertas" onClick={advanceOrderBumps}>Arraste →</button></header><div ref={carouselRef} className="source-order-carousel" aria-label="Produtos para adicionar ao pedido">{SHOP.filter(product=>product.group==="order-bump").map(product=>{const added=(ctx.shopQty[product.id]??0)>0;return <article className="source-order-product" key={product.id}><img src={product.image} alt={product.name} width={100} height={100} loading="lazy"/><strong>{product.name}</strong><div className="source-order-price">{product.compare&&<del>{money(product.compare)}</del>}<b>{catalogPrice(product.price)}</b></div><Button type="button" variant="source" size="source" className="source-order-product-add" data-order-bump-toggle={product.id} aria-pressed={added}>{added?"✓ Adicionado":"+ Adicionar"}</Button>{product.id==="jaqueta-norisk-tornado"&&(ctx.jacketSizeOpen||added)&&<div className="source-order-sizes" aria-label="Escolha o tamanho da jaqueta">{(["P","M","G","GG"] as const).map(size=><Button key={size} type="button" variant="source" size="source" className={cn("source-order-size",ctx.jacketSize===size&&"is-selected")} data-order-bump-size={size} aria-pressed={ctx.jacketSize===size}>{size}</Button>)}</div>}</article>;})}</div></section><div className="source-order-totals"><div><span>Subtotal</span><b>{ctx.pricingReady?money(listSubtotal):"Valor a confirmar"}</b></div><div className="source-order-discount-total"><span>Desconto total</span><b>-{money(totalDiscount)}</b></div><div><span>Frete ({shippingOption?.name??"Entrega"})</span><b className={!shippingOption?.price?"source-free-shipping":undefined}>{shippingOption?.price?money(shippingOption.price):"Grátis"}</b></div><div className="source-order-total"><strong>Total</strong><strong>{ctx.pricingReady&&subtotal>0?money(ctx.total):"Valor a confirmar"}</strong></div></div></div>;}
function ShippingOptions(){const ctx=useStoreContext();return <>{SHIPPING.map(s=>{const logo=s.id==="free"?fullShippingLogo:s.id==="jadlog"?jadlogShippingLogo:sedexShippingLogo;const logoAlt=s.id==="free"?"Full":s.id==="jadlog"?"Jadlog":"Sedex";return <Button key={s.id} variant="source" size="source" className={cn('source-shipping-option',ctx.shipping===s.id&&'on')} data-ship={s.id} aria-pressed={ctx.shipping===s.id}><span className="source-shipping-radio" aria-hidden="true"><i /></span><img className="source-shipping-logo" src={logo} alt={logoAlt}/><span className="source-shipping-copy"><b>{s.name}</b><small>{s.days}</small></span><strong className={s.price?undefined:"source-free-text"}>{s.price?money(s.price):'Grátis'}</strong></Button>})}{ctx.cep.isPending&&<p role="status">Buscando endereço…</p>}</>;}
function ChatLog(){const ctx=useStoreContext();const ref=useRef<HTMLDivElement>(null);useEffect(()=>{ref.current?.scrollIntoView({block:'nearest'});},[ctx.messages]);return <>{ctx.messages.map(m=><div key={m.id} className={cn('m',m.role==='user'?'u':'a')}>{m.text}</div>)}<div ref={ref}/></>;}
function ChatChips(){const ctx=useStoreContext();const menus:Record<string,string[]>={root:['O galão e os kits','Entrega e frete','Pagamento','Rastreio do pedido','Segurança e garantia'],kit:['O que vem em cada kit?','Qual kit compensa mais?','Posso comprar só 1 galão?'],delivery:['Quanto tempo leva para chegar?','Quanto custa o frete?','Quais opções de entrega existem?'],payment:['Como recebo o QR Code?','Onde fica o código Copia e Cola?','O PIX expirou ou deu erro','Meu pagamento já foi confirmado?'],tracking:['Quando recebo o rastreio?','Como acompanho meu pedido?','Não recebi meu rastreio'],security:['É seguro comprar?','Qual é a garantia?','Como funciona troca ou devolução?']};const rootMenus:Record<string,string>={'O galão e os kits':'kit','Entrega e frete':'delivery','Pagamento':'payment','Rastreio do pedido':'tracking','Segurança e garantia':'security'};return <>{(menus[ctx.chatMenu]??menus['root']??[]).map(label=><Button variant="source" size="source" key={label} {...(ctx.chatMenu==='root'?{'data-chat-menu':rootMenus[label]}:{'data-chat-reply':label})}>{label}</Button>)}{ctx.chatMenu!=='root'&&<Button variant="source" size="source" data-chat-menu="root">← Voltar ao menu</Button>}</>;}

const CHAT_REPLIES:Record<string,string>={"O que vem em cada kit?": "São galões de OMO Lavanderia de 7 litros.\n\n• 1 galão de 7 litros — R$ 39,90\n• Pague 2, leve 3 — R$ 79,80\n• 5 galões de 7 litros — R$ 129,90\n\nO selo Mais vendido fica no Pague 2, leve 3.", "Qual kit compensa mais?": "O kit em destaque é o Pague 2, leve 3: 3 galões por R$ 79,80, o preço de 2. O kit de 5 galões fica R$ 129,90.", "Posso comprar só 1 galão?": "Sim. Na hora de comprar, escolha 1 galão de 7 litros por R$ 39,90. Também dá para levar o Pague 2, leve 3 ou o kit de 5 galões.", "Quanto tempo leva para chegar?": "No checkout você escolhe:\n\n• Frete Grátis — entrega em 10 a 12 dias\n• JADLOG — 2 a 5 dias corridos\n• SEDEX 12 — de 12h a 24h", "Quanto custa o frete?": "A opção padrão é Frete Grátis. Se quiser mais rápido, a JADLOG custa R$ 15,90 e o SEDEX 12 custa R$ 29,90. O valor entra no total antes de gerar o PIX.", "Quais opções de entrega existem?": "São três: Frete Grátis (10 a 12 dias), JADLOG (2 a 5 dias corridos, R$ 15,90) e SEDEX 12 (12h a 24h, R$ 29,90).", "Como recebo o QR Code?": "Depois de preencher a identificação e o endereço, toque em IR PARA O PAGAMENTO. O QR Code aparece na etapa Pagamento, na mesma tela.", "Onde fica o código Copia e Cola?": "Na etapa Pagamento, abaixo do valor total. Toque em COPIAR CÓDIGO PIX e cole no aplicativo do seu banco.", "O PIX expirou ou deu erro": "O código fica disponível por 10 minutos. Se expirar ou der erro, volte para a etapa de pagamento e gere um novo QR Code.", "Meu pagamento já foi confirmado?": "A tela acompanha a confirmação do banco. Em geral isso leva cerca de 1 minuto depois que o PIX é pago.", "Quando recebo o rastreio?": "O código de rastreio é enviado para o e-mail informado na identificação, depois que o pedido é despachado. Confira também a caixa de spam.", "Como acompanho meu pedido?": "Use o código de rastreio que chega no e-mail do pedido. O envio começa depois que o PIX é confirmado.", "Não recebi meu rastreio": "Confira o spam e o e-mail digitado no checkout. O rastreio só sai depois da confirmação do PIX e do despacho. Se o pagamento ainda estiver pendente, o pedido ainda não foi enviado.", "É seguro comprar?": "O pagamento é por PIX. Os dados informados são usados para gerar o pedido, a nota e a entrega.", "Qual é a garantia?": "A compra tem devolução gratuita em 30 dias. Se o pedido não for despachado em até 7 dias úteis, ele é cancelado e o valor é reembolsado.", "Como funciona troca ou devolução?": "Você pode solicitar a devolução em até 30 dias. O reembolso, quando aprovado, segue em até 7 dias úteis. Se o pedido não for enviado no prazo, o cancelamento e o estorno são feitos automaticamente."};
function SourceMarkup(){const ctx=useStoreContext();return (<><div id="photo-sheet" className="source-photo-sheet" role="dialog" aria-modal="true" aria-label="Foto da avaliação" hidden={ctx.panel!=="photo"}><Button variant="source" size="source" data-close-sheet aria-label="Fechar foto">×</Button>{ctx.photo&&<img src={ctx.photo} alt="Foto da avaliação"/>}</div>

<div id="topo" className={"phone-shell"}>
<header className={"site-header shp-top"}>
<Button type="button" aria-label="Voltar" className={"shp-ico shp-back"} variant={"source"} size={"source"}>
<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M15 5 8 12l7 7"></path>
</svg>

</Button>

<Button type="button" data-open-search="" className={"mall-search"} variant={"source"} size={"source"}><svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><circle cx="11" cy="11" r="7" fill="none" strokeWidth="2" className={"source-inline-1"}></circle>
<path d="m16 16 4 4" fill="none" strokeWidth="2" strokeLinecap="round" className={"source-inline-2"}></path>
</svg>
<span >{"Buscar mais na loja"}</span>
</Button>

<Button type="button" data-open-sheet="chat-sheet" aria-label="Conversar agora" className={"shp-ico"} variant={"source"} size={"source"}>
<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M6 17.5 4 20V6.5A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5v8A2.5 2.5 0 0 1 17.5 17H8z"></path>
</svg>

</Button>

<Button type="button" data-open-cart="" aria-label="Abrir sacola" className={"header-bag shp-ico"} variant={"source"} size={"source"}>
<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M6 7h12l-1 13H7L6 7Z"></path>
<path d="M9 7a3 3 0 0 1 6 0"></path>
</svg>

<span className={"bag-count"} hidden={ctx.count===0}>{ctx.count}</span>

</Button>

</header>

<nav aria-label="Categorias" className={"mall-crumb"}><span >{"Shopee"}</span>
<span >{"Casa e Construção"}</span>
<span >{"Artigos de Cuidados com a Casa"}</span>
<span >{"Lavanderia"}</span>
<b >{"Lava Roupas Líquido Profissional Omo Pro 7L"}</b>
</nav>

<div className={"benefit-bar"}>
<div className={"brand-line"}></div>

<div className={"benefit-row"}>
<img src="/__l5e/assets-v1/81dd0aaf-d159-47bd-ab0c-9ce422513ffb/images--icons--omo-logo.jpg" alt="OMO" width="92" height="32" className={"brand-logo source-inline-3"} />
<span className={"benefit-sep"}></span>

<div className={"benefit-mask"}>
<div className={"trust-marquee benefit-track"}>
<span className={"benefit-item"}><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" className={"source-inline-4"}><path d="M3.85 8.62a4 4 0 0 1 4.78-4.77 4 4 0 0 1 6.74 0 4 4 0 0 1 4.78 4.78 4 4 0 0 1 0 6.74 4 4 0 0 1-4.77 4.78 4 4 0 0 1-6.75 0 4 4 0 0 1-4.78-4.77 4 4 0 0 1 0-6.76Z"></path>
<path d="m9 12 2 2 4-4"></path>
</svg>
{"Limpeza Profissional"}</span>

<span className={"benefit-item"}><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" className={"source-inline-5"}><path d="M12 3 5 6v6c0 4.5 3.1 7.4 7 9 3.9-1.6 7-4.5 7-9V6l-7-3Z"></path>
<path d="m9 12 2 2 4-4"></path>
</svg>
{"Garantia oficial 12 meses"}</span>

<span className={"benefit-item"}><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" className={"source-inline-6"}><path d="M12 3v12"></path>
<path d="m8 11 4 4 4-4"></path>
<path d="M5 21h14"></path>
</svg>
{"Reembolso imediato"}</span>

<span className={"benefit-item"}><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" className={"source-inline-7"}><rect x="4" y="11" width="16" height="10" rx="2"></rect>
<path d="M8 11V8a4 4 0 0 1 8 0v3"></path>
</svg>
{"Compra 100% Segura"}</span>

<span className={"benefit-item"}><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" className={"source-inline-8"}><path d="M3.85 8.62a4 4 0 0 1 4.78-4.77 4 4 0 0 1 6.74 0 4 4 0 0 1 4.78 4.78 4 4 0 0 1 0 6.74 4 4 0 0 1-4.77 4.78 4 4 0 0 1-6.75 0 4 4 0 0 1-4.78-4.77 4 4 0 0 1 0-6.76Z"></path>
<path d="m9 12 2 2 4-4"></path>
</svg>
{"Limpeza Profissional"}</span>

<span className={"benefit-item"}><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" className={"source-inline-9"}><path d="M12 3 5 6v6c0 4.5 3.1 7.4 7 9 3.9-1.6 7-4.5 7-9V6l-7-3Z"></path>
<path d="m9 12 2 2 4-4"></path>
</svg>
{"Garantia oficial 12 meses"}</span>

<span className={"benefit-item"}><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" className={"source-inline-10"}><path d="M12 3v12"></path>
<path d="m8 11 4 4 4-4"></path>
<path d="M5 21h14"></path>
</svg>
{"Reembolso imediato"}</span>

<span className={"benefit-item"}><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" className={"source-inline-11"}><rect x="4" y="11" width="16" height="10" rx="2"></rect>
<path d="M8 11V8a4 4 0 0 1 8 0v3"></path>
</svg>
{"Compra 100% Segura"}</span>

</div>

</div>

</div>

</div>

<main id="main-content" className={"product-presentation"}>
<section aria-label="Imagens do produto" className={"product-gallery"}>
<div tabIndex={0} className={"gallery-track"} ref={ctx.galleryRef} onScroll={ctx.onGalleryScroll}>
<div className={"gallery-slide"}>
<img data-gallery-hero="" src="/__l5e/assets-v1/dfe1a861-af9c-4f59-9dc3-6d0a05b3ef4e/lojas--mixmor--omo-pro.webp" alt="Lava Roupas Líquido Profissional Omo Pro 7L" className={"product-image-module__scEh1G__rounded"} />
</div>

<div className={"gallery-slide"}>
<img src="/__l5e/assets-v1/87b1bcde-91d5-4e5d-a918-b0350f6d1a16/lojas--omo--produtos--produto1--imagens--mulher-600.webp" alt="Pague 2, Leve 3 — imagem 2" className={"product-image-module__scEh1G__rounded"} />
</div>

<div className={"gallery-slide"}>
<img src="/__l5e/assets-v1/9e6bf1aa-4ab8-41c2-a305-3e6f38801ac7/lojas--omo--produtos--produto1--imagens--imagem2-600.webp" alt="Pague 2, Leve 3 — imagem 3" className={"product-image-module__scEh1G__rounded"} />
</div>

<div className={"gallery-slide"}>
<img src="/__l5e/assets-v1/8e60d76b-2546-44b0-8aa5-0adeded10e7c/lojas--omo--produtos--produto1--imagens--imagem3-600.webp" alt="Pague 2, Leve 3 — imagem 4" className={"product-image-module__scEh1G__rounded"} />
</div>

</div>

<Button type="button" aria-label="Imagem anterior" className={"gallery-arrow gallery-arrow-prev"} variant={"source"} size={"source"}>
<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4"><path d="m9 18 6-6-6-6"></path>
</svg>

</Button>

<Button type="button" aria-label="Próxima imagem" className={"gallery-arrow gallery-arrow-next"} variant={"source"} size={"source"}>
<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4"><path d="m9 18 6-6-6-6"></path>
</svg>

</Button>

<span className={"gallery-count"}>{ctx.gallery+1}/4</span>

<span aria-hidden="true" className={"bf-ribbon"}><b >{"BLACK"}</b>
<small >{"FRIDAY"}</small>
</span>

</section>

<div aria-label="Oferta relâmpago" className={"flash-offer"}>
<span className={"flash-pricing"}>
<span className={"flash-price-row"}>
<span className={"flash-badge"}>{"-"}<span data-anchor-off="">{"50"}</span>
{"%"}</span>

<del className="flash-compare-price">{money(326.33)}</del>

<strong data-anchor-price="" className={"flash-price"}>{money(ctx.kit.price)}</strong>

<span className={"shp-pix"}>{"no Pix"}</span>

</span>

</span>

<span className={"shp-sold"}><span >{"40mil+ Vendido(s)"}</span>
<Button type="button" aria-label="Salvar" className={"shp-heart"} variant={"source"} size={"source"} aria-pressed={ctx.saved}><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><path d="M19 14c1.5-1.4 3-3.1 3-5.5A4.5 4.5 0 0 0 12 6.2 4.5 4.5 0 0 0 2 8.5C2 10.9 3.5 12.6 5 14l7 7 7-7Z"></path>
</svg>
</Button>
</span>

<span className={"flash-copy"}>
<span className={"flash-heading"}><svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M13 2 4 14h7l-1 8 10-14h-7l0-6z"></path>
</svg>
<span >{"Oferta Relâmpago"}</span>
</span>

<span className={"flash-countdown"}>{"Termina em "}<strong role="timer" className={"flash-timer"}>{ctx.clock}</strong>
</span>

</span>

</div>

<section className={"offer section-pad offer-anchor"}>
<Button type="button" data-open-kits="buy" className={"save-pill"} variant={"source"} size={"source"}>
<span ><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M4 7h16v4a2 2 0 0 0 0 4v4H4v-4a2 2 0 0 0 0-4Z"></path>
<path d="M9 7v10"></path>
</svg>
<span data-anchor-save="">Economize {money(ctx.kit.compare-ctx.kit.price)}</span>
</span>

<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="m9 18 6-6-6-6"></path>
</svg>

</Button>

<div className={"offer-kickers"}>
<span >{"LAVANDERIA PROFISSIONAL 7L"}</span>

<span className={"today"}>{"SOMENTE HOJE"}</span>

</div>

<div className={"product-title-module__deidsG__row"}>
<h1 className={"product-title-module__deidsG__title"}>
<span className={"shp-full"}>{"Full"}</span>
<span title="Oficial" className={"bf-1111"}>{"Oficial"}</span>

<span className={"product-title"}>{"Lava Roupas Líquido Profissional Omo Pro 7L"}</span>

</h1>

<Button type="button" data-save="" aria-label="Salvar" className={"product-title-module__deidsG__button"} variant={"source"} size={"source"} aria-pressed={ctx.saved}>
<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><path d="M19 14c1.5-1.4 3-3.1 3-5.5A4.5 4.5 0 0 0 12 6.2 4.5 4.5 0 0 0 2 8.5C2 10.9 3.5 12.6 5 14l7 7 7-7Z"></path>
</svg>

</Button>

</div>

<div className={"anchor-meta"}>
<a href="#avaliacoes" aria-label="Nota 4.9, 280 ou mais avaliações" className={"offer-social"}>
<span className={"rating-value"}>{"4.9 "}<svg viewBox="0 0 24 24" width="13" height="13" className={"source-inline-12"}><path d="m12 2.8 2.7 5.6 6.2.9-4.5 4.3 1.1 6.1L12 16.8 6.5 19.7l1.1-6.1L3.1 9.3l6.2-.9L12 2.8z"></path>
</svg>
</span>

<span className={"rating-count"}>{"280+ avaliações"}</span>

</a>

<span aria-hidden="true" className={"anchor-dot"}></span>

<span >{"Frete "}<span className="source-free-text">grátis</span></span>

</div>

<p className={"stock-left"}><i aria-hidden="true"></i>
{" Apenas 16 galões disponíveis"}</p>

</section>

<div className={"shp-ship"}>
<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={"shp-truck"}><path d="M3 7h11v8H3z"></path>
<path d="M14 10h4.2L21 13.2V15h-7"></path>
<circle cx="7" cy="17.5" r="1.6"></circle>
<circle cx="17" cy="17.5" r="1.6"></circle>
</svg>

<p className={"shp-arrive"}><b >{"Chega amanhã"}</b>
{" comprando até às 23h59"}</p>

<span aria-hidden="true" className={"shp-ship-go"}>{"›"}</span>

<p className={"shp-freight"}><b >{"Frete "}<span className="source-free-text">grátis</span></b>

<s >{"R$ 22,65"}</s>

<span >{"R$ 0,00"}</span>
</p>

</div>

<a href="#avaliacoes" className={"shp-rank"}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={"source-inline-13"}><path d="M8 4h8v6a4 4 0 0 1-8 0V4Z"></path>
<path d="M8 6H5.5A2.5 2.5 0 0 0 8 9"></path>
<path d="M16 6h2.5A2.5 2.5 0 0 1 16 9"></path>
<path d="M12 14v3"></path>
<path d="M9 20h6"></path>
</svg>
<span >{"No. 2 Mais Vendidos em Sabão em Pó"}</span>
<b aria-hidden="true">{"›"}</b>
</a>

<section data-product-section-flat="true" className={"authenticity-module__XorYFq__section"}>
<div className={"authenticity-module__XorYFq__card"}>
<div className={"authenticity-module__XorYFq__body"}>
<div aria-hidden="true" className={"authenticity-module__XorYFq__qr"}><svg viewBox="0 0 33 33" width="32" height="32" aria-hidden="true" className={"auth-qr"}><rect width="33" height="33" className={"source-inline-14"}></rect>
<g ><rect x="0" y="0" width="7" height="7" className={"source-inline-15"}></rect>
<rect x="1" y="1" width="5" height="5" className={"source-inline-16"}></rect>
<rect x="2" y="2" width="3" height="3" className={"source-inline-17"}></rect>
</g>
<g ><rect x="26" y="0" width="7" height="7" className={"source-inline-18"}></rect>
<rect x="27" y="1" width="5" height="5" className={"source-inline-19"}></rect>
<rect x="28" y="2" width="3" height="3" className={"source-inline-20"}></rect>
</g>
<g ><rect x="0" y="26" width="7" height="7" className={"source-inline-21"}></rect>
<rect x="1" y="27" width="5" height="5" className={"source-inline-22"}></rect>
<rect x="2" y="28" width="3" height="3" className={"source-inline-23"}></rect>
</g>
<rect x="8" y="8" width="1" height="1" className={"source-inline-24"}></rect>
<rect x="9" y="8" width="1" height="1" className={"source-inline-25"}></rect>
<rect x="10" y="8" width="1" height="1" className={"source-inline-26"}></rect>
<rect x="11" y="8" width="1" height="1" className={"source-inline-27"}></rect>
<rect x="12" y="8" width="1" height="1" className={"source-inline-28"}></rect>
<rect x="13" y="8" width="1" height="1" className={"source-inline-29"}></rect>
<rect x="14" y="8" width="1" height="1" className={"source-inline-30"}></rect>
<rect x="15" y="8" width="1" height="1" className={"source-inline-31"}></rect>
<rect x="16" y="8" width="1" height="1" className={"source-inline-32"}></rect>
<rect x="17" y="8" width="1" height="1" className={"source-inline-33"}></rect>
<rect x="18" y="8" width="1" height="1" className={"source-inline-34"}></rect>
<rect x="19" y="8" width="1" height="1" className={"source-inline-35"}></rect>
<rect x="20" y="8" width="1" height="1" className={"source-inline-36"}></rect>
<rect x="21" y="8" width="1" height="1" className={"source-inline-37"}></rect>
<rect x="22" y="8" width="1" height="1" className={"source-inline-38"}></rect>
<rect x="23" y="8" width="1" height="1" className={"source-inline-39"}></rect>
<rect x="24" y="8" width="1" height="1" className={"source-inline-40"}></rect>
<rect x="8" y="9" width="1" height="1" className={"source-inline-41"}></rect>
<rect x="9" y="9" width="1" height="1" className={"source-inline-42"}></rect>
<rect x="10" y="9" width="1" height="1" className={"source-inline-43"}></rect>
<rect x="11" y="9" width="1" height="1" className={"source-inline-44"}></rect>
<rect x="12" y="9" width="1" height="1" className={"source-inline-45"}></rect>
<rect x="13" y="9" width="1" height="1" className={"source-inline-46"}></rect>
<rect x="14" y="9" width="1" height="1" className={"source-inline-47"}></rect>
<rect x="15" y="9" width="1" height="1" className={"source-inline-48"}></rect>
<rect x="16" y="9" width="1" height="1" className={"source-inline-49"}></rect>
<rect x="17" y="9" width="1" height="1" className={"source-inline-50"}></rect>
<rect x="18" y="9" width="1" height="1" className={"source-inline-51"}></rect>
<rect x="19" y="9" width="1" height="1" className={"source-inline-52"}></rect>
<rect x="20" y="9" width="1" height="1" className={"source-inline-53"}></rect>
<rect x="21" y="9" width="1" height="1" className={"source-inline-54"}></rect>
<rect x="22" y="9" width="1" height="1" className={"source-inline-55"}></rect>
<rect x="23" y="9" width="1" height="1" className={"source-inline-56"}></rect>
<rect x="24" y="9" width="1" height="1" className={"source-inline-57"}></rect>
<rect x="8" y="13" width="1" height="1" className={"source-inline-58"}></rect>
<rect x="9" y="13" width="1" height="1" className={"source-inline-59"}></rect>
<rect x="10" y="13" width="1" height="1" className={"source-inline-60"}></rect>
<rect x="11" y="13" width="1" height="1" className={"source-inline-61"}></rect>
<rect x="12" y="13" width="1" height="1" className={"source-inline-62"}></rect>
<rect x="13" y="13" width="1" height="1" className={"source-inline-63"}></rect>
<rect x="14" y="13" width="1" height="1" className={"source-inline-64"}></rect>
<rect x="15" y="13" width="1" height="1" className={"source-inline-65"}></rect>
<rect x="16" y="13" width="1" height="1" className={"source-inline-66"}></rect>
<rect x="17" y="13" width="1" height="1" className={"source-inline-67"}></rect>
<rect x="18" y="13" width="1" height="1" className={"source-inline-68"}></rect>
<rect x="19" y="13" width="1" height="1" className={"source-inline-69"}></rect>
<rect x="20" y="13" width="1" height="1" className={"source-inline-70"}></rect>
<rect x="21" y="13" width="1" height="1" className={"source-inline-71"}></rect>
<rect x="22" y="13" width="1" height="1" className={"source-inline-72"}></rect>
<rect x="23" y="13" width="1" height="1" className={"source-inline-73"}></rect>
<rect x="24" y="13" width="1" height="1" className={"source-inline-74"}></rect>
<rect x="8" y="14" width="1" height="1" className={"source-inline-75"}></rect>
<rect x="9" y="14" width="1" height="1" className={"source-inline-76"}></rect>
<rect x="10" y="14" width="1" height="1" className={"source-inline-77"}></rect>
<rect x="11" y="14" width="1" height="1" className={"source-inline-78"}></rect>
<rect x="12" y="14" width="1" height="1" className={"source-inline-79"}></rect>
<rect x="13" y="14" width="1" height="1" className={"source-inline-80"}></rect>
<rect x="14" y="14" width="1" height="1" className={"source-inline-81"}></rect>
<rect x="15" y="14" width="1" height="1" className={"source-inline-82"}></rect>
<rect x="16" y="14" width="1" height="1" className={"source-inline-83"}></rect>
<rect x="17" y="14" width="1" height="1" className={"source-inline-84"}></rect>
<rect x="18" y="14" width="1" height="1" className={"source-inline-85"}></rect>
<rect x="19" y="14" width="1" height="1" className={"source-inline-86"}></rect>
<rect x="20" y="14" width="1" height="1" className={"source-inline-87"}></rect>
<rect x="21" y="14" width="1" height="1" className={"source-inline-88"}></rect>
<rect x="22" y="14" width="1" height="1" className={"source-inline-89"}></rect>
<rect x="23" y="14" width="1" height="1" className={"source-inline-90"}></rect>
<rect x="24" y="14" width="1" height="1" className={"source-inline-91"}></rect>
<rect x="8" y="18" width="1" height="1" className={"source-inline-92"}></rect>
<rect x="9" y="18" width="1" height="1" className={"source-inline-93"}></rect>
<rect x="10" y="18" width="1" height="1" className={"source-inline-94"}></rect>
<rect x="11" y="18" width="1" height="1" className={"source-inline-95"}></rect>
<rect x="12" y="18" width="1" height="1" className={"source-inline-96"}></rect>
<rect x="13" y="18" width="1" height="1" className={"source-inline-97"}></rect>
<rect x="14" y="18" width="1" height="1" className={"source-inline-98"}></rect>
<rect x="15" y="18" width="1" height="1" className={"source-inline-99"}></rect>
<rect x="16" y="18" width="1" height="1" className={"source-inline-100"}></rect>
<rect x="17" y="18" width="1" height="1" className={"source-inline-101"}></rect>
<rect x="18" y="18" width="1" height="1" className={"source-inline-102"}></rect>
<rect x="19" y="18" width="1" height="1" className={"source-inline-103"}></rect>
<rect x="20" y="18" width="1" height="1" className={"source-inline-104"}></rect>
<rect x="21" y="18" width="1" height="1" className={"source-inline-105"}></rect>
<rect x="22" y="18" width="1" height="1" className={"source-inline-106"}></rect>
<rect x="23" y="18" width="1" height="1" className={"source-inline-107"}></rect>
<rect x="24" y="18" width="1" height="1" className={"source-inline-108"}></rect>
<rect x="8" y="19" width="1" height="1" className={"source-inline-109"}></rect>
<rect x="9" y="19" width="1" height="1" className={"source-inline-110"}></rect>
<rect x="10" y="19" width="1" height="1" className={"source-inline-111"}></rect>
<rect x="11" y="19" width="1" height="1" className={"source-inline-112"}></rect>
<rect x="12" y="19" width="1" height="1" className={"source-inline-113"}></rect>
<rect x="13" y="19" width="1" height="1" className={"source-inline-114"}></rect>
<rect x="14" y="19" width="1" height="1" className={"source-inline-115"}></rect>
<rect x="15" y="19" width="1" height="1" className={"source-inline-116"}></rect>
<rect x="16" y="19" width="1" height="1" className={"source-inline-117"}></rect>
<rect x="17" y="19" width="1" height="1" className={"source-inline-118"}></rect>
<rect x="18" y="19" width="1" height="1" className={"source-inline-119"}></rect>
<rect x="19" y="19" width="1" height="1" className={"source-inline-120"}></rect>
<rect x="20" y="19" width="1" height="1" className={"source-inline-121"}></rect>
<rect x="21" y="19" width="1" height="1" className={"source-inline-122"}></rect>
<rect x="22" y="19" width="1" height="1" className={"source-inline-123"}></rect>
<rect x="23" y="19" width="1" height="1" className={"source-inline-124"}></rect>
<rect x="24" y="19" width="1" height="1" className={"source-inline-125"}></rect>
<rect x="8" y="23" width="1" height="1" className={"source-inline-126"}></rect>
<rect x="9" y="23" width="1" height="1" className={"source-inline-127"}></rect>
<rect x="10" y="23" width="1" height="1" className={"source-inline-128"}></rect>
<rect x="11" y="23" width="1" height="1" className={"source-inline-129"}></rect>
<rect x="12" y="23" width="1" height="1" className={"source-inline-130"}></rect>
<rect x="13" y="23" width="1" height="1" className={"source-inline-131"}></rect>
<rect x="14" y="23" width="1" height="1" className={"source-inline-132"}></rect>
<rect x="15" y="23" width="1" height="1" className={"source-inline-133"}></rect>
<rect x="16" y="23" width="1" height="1" className={"source-inline-134"}></rect>
<rect x="17" y="23" width="1" height="1" className={"source-inline-135"}></rect>
<rect x="18" y="23" width="1" height="1" className={"source-inline-136"}></rect>
<rect x="19" y="23" width="1" height="1" className={"source-inline-137"}></rect>
<rect x="20" y="23" width="1" height="1" className={"source-inline-138"}></rect>
<rect x="21" y="23" width="1" height="1" className={"source-inline-139"}></rect>
<rect x="22" y="23" width="1" height="1" className={"source-inline-140"}></rect>
<rect x="23" y="23" width="1" height="1" className={"source-inline-141"}></rect>
<rect x="24" y="23" width="1" height="1" className={"source-inline-142"}></rect>
<rect x="8" y="24" width="1" height="1" className={"source-inline-143"}></rect>
<rect x="9" y="24" width="1" height="1" className={"source-inline-144"}></rect>
<rect x="10" y="24" width="1" height="1" className={"source-inline-145"}></rect>
<rect x="11" y="24" width="1" height="1" className={"source-inline-146"}></rect>
<rect x="12" y="24" width="1" height="1" className={"source-inline-147"}></rect>
<rect x="13" y="24" width="1" height="1" className={"source-inline-148"}></rect>
<rect x="14" y="24" width="1" height="1" className={"source-inline-149"}></rect>
<rect x="15" y="24" width="1" height="1" className={"source-inline-150"}></rect>
<rect x="16" y="24" width="1" height="1" className={"source-inline-151"}></rect>
<rect x="17" y="24" width="1" height="1" className={"source-inline-152"}></rect>
<rect x="18" y="24" width="1" height="1" className={"source-inline-153"}></rect>
<rect x="19" y="24" width="1" height="1" className={"source-inline-154"}></rect>
<rect x="20" y="24" width="1" height="1" className={"source-inline-155"}></rect>
<rect x="21" y="24" width="1" height="1" className={"source-inline-156"}></rect>
<rect x="22" y="24" width="1" height="1" className={"source-inline-157"}></rect>
<rect x="23" y="24" width="1" height="1" className={"source-inline-158"}></rect>
<rect x="24" y="24" width="1" height="1" className={"source-inline-159"}></rect>
</svg>
<svg viewBox="0 0 24 24" aria-hidden="true" className={"auth-seal"}><path d="M3.85 8.62a4 4 0 0 1 4.78-4.77 4 4 0 0 1 6.74 0 4 4 0 0 1 4.78 4.78 4 4 0 0 1 0 6.74 4 4 0 0 1-4.77 4.78 4 4 0 0 1-6.75 0 4 4 0 0 1-4.78-4.77 4 4 0 0 1 0-6.76Z" className={"source-inline-160"}></path>
<path fill="none" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" d="m9 12 2 2 4-4" className={"source-inline-161"}></path>
</svg>
</div>

<div className={"authenticity-module__XorYFq__content"}>
<div className={"authenticity-module__XorYFq__heading"}>
<span className={"authenticity-module__XorYFq__title"}>{"Produto 100% original"}</span>

<span className={"authenticity-module__XorYFq__badge"}>{"Verificado"}</span>

</div>

<p className={"authenticity-module__XorYFq__description"}>{"Cada embalagem tem um QR Code único. Escaneie para conferir as informações do produto na página de verificação da nossa loja."}</p>

<div className={"authenticity-module__XorYFq__volume"}>
<span className={"authenticity-module__XorYFq__volumeLabel"}>{"Volume"}</span>

<span className={"authenticity-module__XorYFq__volumeValue"}>{"7 LITROS"}</span>

</div>

</div>

</div>

<div className={"authenticity-module__XorYFq__footer"}>
<div className={"authenticity-module__XorYFq__benefit"}><span >{"Produto original"}</span>
</div>

<div className={"authenticity-module__XorYFq__benefit"}><span >{"Selo rastreável"}</span>
</div>

</div>

</div>

</section>

<details className={"product-shipping-module__0o8pQG__card"}>
<summary aria-label="Ver detalhes do frete e da entrega" className={"product-shipping-module__0o8pQG__summary"}><svg width="18" height="18" viewBox="0 0 48 48" fill="currentColor" stroke="none" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={"product-shipping-module__0o8pQG__truck"}><path d="M9.73 7c-.78 0-1.48 0-2.06.05-.63.05-1.29.16-1.94.5a5 5 0 0 0-2.19 2.18 4.5 4.5 0 0 0-.4 1.27H27.2c.87 0 1.4 0 1.8.03a2.58 2.58 0 0 1 .45.08 1 1 0 0 1 .45.45l.02.06.05.37c.03.4.03.94.03 1.81V26a1 1 0 0 0 1 1h2a1 1 0 0 0 1-1v-8h4.03c1.23 0 1.36.03 1.44.05a1 1 0 0 1 .38.24c.06.06.14.16.69 1.26l.8 1.6a33.9 33.9 0 0 1 1.88 4.08 15 15 0 0 1 .64 2.7c.14 1 .14 2.04.14 4.5V36h-3.5a6.8 6.8 0 0 0-13 0h-8a6.8 6.8 0 0 0-12.48-1.24C7 34.4 7 33.91 7 33.2V32a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1v1.27c0 .78 0 1.48.05 2.06.05.63.16 1.29.5 1.94a5 5 0 0 0 2.87 2.46A6.8 6.8 0 0 0 19.5 40h8a6.8 6.8 0 0 0 13 0h3.95c.23 0 .52 0 .77-.02.29-.02.7-.08 1.14-.3a3 3 0 0 0 1.62-2.46c.02-.25.02-.54.02-.77v-4.19c0-2.24 0-3.57-.18-4.88a19 19 0 0 0-.81-3.43c-.42-1.25-1.02-2.44-2.02-4.45l-.87-1.74-.1-.19a7.7 7.7 0 0 0-1.38-2.14 5 5 0 0 0-1.86-1.16 7.7 7.7 0 0 0-2.54-.27H34v-.27c0-.78 0-1.48-.05-2.06a5.08 5.08 0 0 0-.5-1.94 5 5 0 0 0-2.18-2.19 5.07 5.07 0 0 0-1.94-.5C28.75 7 28.05 7 27.27 7H9.73Zm.1 31.37v-.74a3.2 3.2 0 1 1 0 .74ZM34 34.8a3.2 3.2 0 1 1 0 6.4 3.2 3.2 0 0 1 0-6.4Z"></path>
<path d="M1 19h16a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1H1a1 1 0 0 0-1 1v2a1 1 0 0 0 1 1ZM3 24a1 1 0 0 1 1-1h8a1 1 0 0 1 1 1v2a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-2Z"></path>
</svg>

<span className={"product-shipping-module__0o8pQG__information"}>
<span className={"product-shipping-module__0o8pQG__prices"}>
<span className={"product-shipping-module__0o8pQG__badge"}>{"Frete "}<span className="source-free-text">grátis</span></span>

<del >{"R$ 26,20"}</del>

</span>

<span className={"product-shipping-module__0o8pQG__delivery"}>{"Previsão de entrega"}</span>

</span>

<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={"product-shipping-module__0o8pQG__chevron"}><path d="m9 5 7 7-7 7"></path>
</svg>
</summary>

<div className={"product-shipping-module__0o8pQG__details"}>
<p ><strong >{"Frete "}<span className="source-free-text">grátis</span>{" em todos os produtos."}</strong>
{" A loja cobre o custo do envio, sem pedido mínimo."}</p>

<p >{"Envio com rastreamento."}</p>

</div>

</details>

<div className={"customer-protections-module__vxuQzG__wrapper"}>
<Button type="button" data-open-sheet="protect-sheet" aria-label="Ver proteção do cliente" className={"customer-protections-module__vxuQzG__card"} variant={"source"} size={"source"}>
<span className={"customer-protections-module__vxuQzG__heading"}>
<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="m12 3 8 3v6c0 5-8 9-8 9s-8-4-8-9V6Z"></path>
<path d="m8 12 3 3 5-6"></path>
</svg>

<span >{"Proteção do cliente"}</span>

<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true" className={"customer-protections-module__vxuQzG__chevron"}><path d="m9 5 7 7-7 7"></path>
</svg>

</span>

<span className={"customer-protections-module__vxuQzG__benefits"}>
<span className={"customer-protections-module__vxuQzG__benefit"}><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="m5 12 4 4L19 6"></path>
</svg>
<span >{"Devolução gratuita"}</span>
</span>

<span className={"customer-protections-module__vxuQzG__benefit"}><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="m5 12 4 4L19 6"></path>
</svg>
<span className={"customer-protections-module__vxuQzG__summaryText"}>{"Proteção e reembolso"}</span>
</span>

<span className={"customer-protections-module__vxuQzG__benefit"}><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="m5 12 4 4L19 6"></path>
</svg>
<span >{"Pagamento seguro"}</span>
</span>

<span className={"customer-protections-module__vxuQzG__benefit"}><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="m5 12 4 4L19 6"></path>
</svg>
<span className={"customer-protections-module__vxuQzG__summaryText"}>{"Garantia de pontualidade"}</span>
</span>

</span>

</Button>

</div>

<section aria-labelledby="coupons-title" className={"section-pad coupons coupon-section"}>
<h2 id="coupons-title" className={"coupons-header"}>
<span className={"coupons-heading"}><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="M4 5h16v5a2 2 0 0 0 0 4v5H4v-5a2 2 0 0 0 0-4Z"></path>
<path d="M9 5v2m0 3v4m0 3v2"></path>
</svg>
{"Cupons da loja"}</span>

<small >{"Toque para aplicar"}</small>

</h2>

<div className={"coupon-list"}>
<Button type="button" data-coupon="OMO5" aria-label="Cupom OMO5 — R$ 5,00 de desconto" className={"coupon"} variant={"source"} size={"source"} disabled={false}>
<span className={"coupon-value"}><span className={"coupon-amount"}><small >{"R$"}</small>
<strong >{"5"}</strong>
</span>
<small className={"coupon-minimum"}>{"min. R$ 15"}</small>
</span>

<span className={"coupon-details"}><span className={"coupon-code"}><strong >{"OMO5"}</strong>
<span className={"coupon-action"}>{ctx.coupon==="OMO5"?"Aplicado":"Pegar"}</span>
</span>
<small className={"coupon-description"}>{"A partir de R$ 15"}</small>
</span>

</Button>

<Button type="button" data-coupon="PIX7" aria-label="Cupom PIX7 — R$ 7,00 de desconto" className={"coupon"} variant={"source"} size={"source"} disabled={false}>
<span className={"coupon-value"}><span className={"coupon-amount"}><small >{"R$"}</small>
<strong >{"7"}</strong>
</span>
<small className={"coupon-minimum"}>{"min. R$ 50"}</small>
</span>

<span className={"coupon-details"}><span className={"coupon-code"}><strong >{"PIX7"}</strong>
<span className={"coupon-action"}>{ctx.coupon==="PIX7"?"Aplicado":"Pegar"}</span>
</span>
<small className={"coupon-description"}>{"A partir de R$ 50"}</small>
</span>

</Button>

<Button type="button" data-coupon="PROMO15" aria-label="Cupom PROMO15 — R$ 15,00 de desconto" className={"coupon"} variant={"source"} size={"source"} disabled={true}>
<span className={"coupon-value"}><span className={"coupon-amount"}><small >{"R$"}</small>
<strong >{"15"}</strong>
</span>
<small className={"coupon-minimum"}>{"min. R$ 100"}</small>
</span>

<span className={"coupon-details"}><span className={"coupon-code"}><strong >{"PROMO15"}</strong>
<span className={"coupon-action"}>{"Indisp."}</span>
</span>
<small className={"coupon-description"}>{"A partir de R$ 100"}</small>
</span>

</Button>

</div>

</section>

<div className={"divider"}></div>

<section id="opcoes" hidden className={"section-pad product-purchase-options-module__ZyYkja__section"}>
<div className={"product-options"}>
<Button type="button" id="produto1" data-kit="kit1" className={"product-option"} variant={"source"} size={"source"} aria-pressed={ctx.kitId==="kit1"}>
<span className={"option-badge"}>{"EXPERIMENTAR"}</span>

<span className={"product-option-image"}><img src="/__l5e/assets-v1/812ae4b7-0d45-4434-ba47-faeff8161303/lojas--omo--produtos--produto1--imagens--kit1-poster.jpg" alt="" /></span>

<span className={"product-option-details"}>
<span className={"product-option-label"}>{"OMO Lavanderia 7L"}</span>

<span className={"product-option-description"}>{"7 litros no total · frete "}<span className="source-free-text">grátis</span></span>

<span data-kit-save="kit1" className={"product-option-savings"}>{"Economize R$ 88,00"}</span>

</span>

<span className={"product-option-prices"}><strong data-kit-sale="kit1">{"R$ 39,90"}</strong>
<del >{"R$ 79,80"}</del>
<small data-kit-off="kit1" hidden></small>
</span>

<span className={"product-option-check"}></span>

</Button>

<Button type="button" id="produto1-kit3" data-kit="kit3" className={"product-option"} variant={"source"} size={"source"} aria-pressed={ctx.kitId==="kit3"}>
<span className={"option-badge"}>{"MAIS VENDIDO"}</span>

<span className={"product-option-image"}><img src="/__l5e/assets-v1/1407004e-c79e-4a8d-a77d-ccd273897071/lojas--omo--produtos--produto1--imagens--hero-tres-galoes.jpg" alt="" /></span>

<span className={"product-option-details"}>
<span className={"product-option-label"}>{"Pague 2, Leve 3"}</span>

<span className={"product-option-description"}>{"21 litros no total · frete "}<span className="source-free-text">grátis</span></span>

<span data-kit-save="kit3" className={"product-option-savings"}>{"Economize R$ 177,69"}</span>

</span>

<span className={"product-option-prices"}><strong data-kit-sale="kit3">{"R$ 79,80"}</strong>
<del >{"R$ 159,60"}</del>
<small data-kit-unit="kit3">{"R$ 26,60 por galão"}</small>
<small data-kit-off="kit3" hidden></small>
</span>

<span className={"product-option-check"}></span>

</Button>

<Button type="button" id="produto1-kit5" data-kit="kit5" className={"product-option"} variant={"source"} size={"source"} aria-pressed={ctx.kitId==="kit5"}>
<span className={"option-badge"}>{"MAIOR ECONOMIA"}</span>

<span className={"product-option-image"}><img src="/__l5e/assets-v1/18538d47-cfc0-47db-a124-95d16d39e6d0/lojas--omo--produtos--produto1--imagens--kit5-poster-square.jpg" alt="" /></span>

<span className={"product-option-details"}>
<span className={"product-option-label"}>{"Kit 5 Galões de 7L"}</span>

<span className={"product-option-description"}>{"35 litros no total · frete "}<span className="source-free-text">grátis</span></span>

<span data-kit-save="kit5" className={"product-option-savings"}>{"Economize R$ 315,69"}</span>

</span>

<span className={"product-option-prices"}><strong data-kit-sale="kit5">{"R$ 129,90"}</strong>
<del >{"R$ 259,80"}</del>
<small data-kit-unit="kit5">{"R$ 25,98 por galão"}</small>
<small data-kit-off="kit5" hidden></small>
</span>

<span className={"product-option-check"}></span>

</Button>

</div>

<div data-live-note="" className={"selected-option-note"}>{"21 litros no kit para cuidar das roupas e economizar"}</div>

</section>

<div className={"divider"}></div>

<section id="loja" className={"loja mall-shop"}>
<div className={"mall-seller"}>
<div aria-hidden="true" className={"mall-avatar"}><img src="/__l5e/assets-v1/46027456-70ea-4585-9f4a-85c84469229e/lojas--mixmor--logo.webp" alt="" /></div>

<div className={"mall-seller-copy"}>
<strong >{"Kit Ferramenta"}</strong>

<span >{"Atacado e varejo desde 2018"}</span>

</div>

<Button type="button" data-open-shop="" className={"mall-store-btn"} variant={"source"} size={"source"}>{"Ver loja"}</Button>

</div>

<div className={"mall-seller-actions"}>
<Button type="button" data-open-sheet="chat-sheet" variant={"source"} size={"source"}>{"Conversar agora"}</Button>

</div>

<dl className={"mall-stats"}>
<div ><dt >{"Taxa de resposta do chat"}</dt>
<dd >{"95%"}</dd>
</div>

<div ><dt >{"Loja desde"}</dt>
<dd >{"2018"}</dd>
</div>

<div ><dt >{"Produtos"}</dt>
<dd >{"3"}</dd>
</div>

<div ><dt >{"Geralmente responde o chat em"}</dt>
<dd >{"poucas horas"}</dd>
</div>

<div ><dt >{"Seguidores"}</dt>
<dd >{"12 mil"}</dd>
</div>

<div ><dt >{"Enviado de"}</dt>
<dd >{"São Paulo"}</dd>
</div>

</dl>

</section>

<section id="avaliacoes" className={"section-pad reviews-module__rkvcnq__reviews"}><div className={"reviews-heading"}><div ><h2 >{"Avaliações do produto (24,4mil)"}</h2>
<p >{"Experiências com o produto e a entrega"}</p>
</div>
<span className={"reviews-verified"}>{"Ver mais"}</span>
</div>
<div className={"review-rating-overview"}><div className={"review-score"}><strong >{"4,9"}</strong>
<span aria-label="4,9 de 5 estrelas" className={"reviews-module__rkvcnq__scoreStar"}><svg width="18" height="18" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
</span>
<span aria-hidden="true" className={"reviews-module__rkvcnq__scoreSeparator"}>{"·"}</span>
<small >{"12.847 avaliações"}</small>
</div>
<div aria-label="Distribuição das avaliações" className={"rating-bars"}><div className={"rating-bar"}><span >{"5 "}<svg width="16" height="16" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
</span>
<div ><i className={"source-inline-162"}></i>
</div>
<span >{"92%"}</span>
</div>
<div className={"rating-bar"}><span >{"4 "}<svg width="16" height="16" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
</span>
<div ><i className={"source-inline-163"}></i>
</div>
<span >{"6%"}</span>
</div>
<div className={"rating-bar"}><span >{"3 "}<svg width="16" height="16" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
</span>
<div ><i className={"source-inline-164"}></i>
</div>
<span >{"1%"}</span>
</div>
<div className={"rating-bar"}><span >{"2 "}<svg width="16" height="16" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
</span>
<div ><i className={"source-inline-165"}></i>
</div>
<span >{"1%"}</span>
</div>
<div className={"rating-bar"}><span >{"1 "}<svg width="16" height="16" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
</span>
<div ><i className={"source-inline-166"}></i>
</div>
<span >{"0%"}</span>
</div>
</div>
</div>
<div className="shp-chips"><span>Ótimo produto (15)</span><span>Entrega rápida (10)</span><span>Chegou no prazo (7)</span></div><div aria-label="Filtrar avaliações" className={"review-filters"}><Button type="button" data-star="all" aria-pressed="true" variant={"source"} size={"source"}>{"Todas (17)"}</Button>
<Button type="button" data-star="5" aria-pressed="false" variant={"source"} size={"source"}>{"5★ (15)"}</Button>
<Button type="button" data-star="4" aria-pressed="false" variant={"source"} size={"source"}>{"4★ (2)"}</Button>
</div>
<div className={"review-list"}><article data-review="5" hidden={(ctx.reviewFilter!=="all"&&ctx.reviewFilter!=="5")||Math.floor(0/3)!==ctx.reviewPage} className={"review-card"}><div className={"review-card-header"}><div className={"review-author"}><img src="/__l5e/assets-v1/04ec55fe-aff7-4ee2-8134-95b38031f470/images--avatares--avatar3.webp" alt="" width="36" height="36" loading="lazy" /><div ><strong >{"Eduardo Ranieri"}</strong>
<span ><b aria-hidden="true">{"·"}</b>
{" Compra verificada"}</span>
</div>
</div>
<small >{"Cliente OMO"}</small>
</div>
<div className={"review-card-rating"}><span role="img" aria-label="5 de 5 estrelas" className={"stars"}><svg width="16" height="16" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="16" height="16" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="16" height="16" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="16" height="16" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="16" height="16" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
</span>
<span >{"Compra confirmada"}</span>
</div>
<div className={"reviews-module__rkvcnq__reviewBody"}><p className={"review-text"}>{"Comprei só um pra testar, pra ver se chegava mesmo e se era bom kkkk. Chegou direitinho, já usei e gostei bastante. Vou comprar de novo com certeza, porque por aqui saiu bem mais em conta."}</p>
<div className={"review-media reviews-module__rkvcnq__reviewThumbnails"}><Button type="button" aria-label="Ampliar foto 1 de Eduardo Ranieri" data-photo="/__l5e/assets-v1/549621d0-b9d4-451c-a7fd-d8db53ccbb5b/lojas--omo--produtos--produto1--depoimentos--imagens--img-omo3.webp" data-alt="Foto enviada por Eduardo Ranieri" variant={"source"} size={"source"}><img src="/__l5e/assets-v1/549621d0-b9d4-451c-a7fd-d8db53ccbb5b/lojas--omo--produtos--produto1--depoimentos--imagens--img-omo3.webp" alt="Foto enviada por Eduardo Ranieri" loading="lazy" width="60" height="60" /></Button>
</div>
</div>
<div className={"review-media reviews-module__rkvcnq__reviewVideo"}></div>
<div className={"review-meta"}><span >{"Item: OMO Lavanderia · 7 L"}</span>
<Button type="button" data-helpful="0" aria-pressed={ctx.helpful["0"]??false} variant={"source"} size={"source"}>{ctx.helpful["0"]?"♥ Útil":"Útil"}</Button>
</div>
</article>
<article data-review="5" hidden={(ctx.reviewFilter!=="all"&&ctx.reviewFilter!=="5")||Math.floor(1/3)!==ctx.reviewPage} className={"review-card"}><div className={"review-card-header"}><div className={"review-author"}><img src="/__l5e/assets-v1/eb85d7dc-9e99-47a5-980c-02acc82be779/images--avatares--avatar4.webp" alt="" width="36" height="36" loading="lazy" /><div ><strong >{"Felipe Almeida"}</strong>
<span ><b aria-hidden="true">{"·"}</b>
{" Compra verificada"}</span>
</div>
</div>
<small >{"Cliente OMO"}</small>
</div>
<div className={"review-card-rating"}><span role="img" aria-label="5 de 5 estrelas" className={"stars"}><svg width="16" height="16" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="16" height="16" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="16" height="16" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="16" height="16" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="16" height="16" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
</span>
<span >{"Compra confirmada"}</span>
</div>
<div className={"reviews-module__rkvcnq__reviewBody"}><p className={"review-text"}>{"Moro no interior e chegou 2 dias antes do prazo, fiquei até surpreso kkk. Fiz um vídeo do galão assim que chegou pra mostrar como veio. Já é meu segundo pedido: o primeiro rendeu tanto aqui em casa que aproveitei pra comprar de novo."}</p>
<div className={"review-media reviews-module__rkvcnq__reviewThumbnails"}><Button type="button" aria-label="Ampliar foto 1 de Felipe Almeida" data-photo="/__l5e/assets-v1/6b00d029-3e6c-43d4-b35f-4d18e543a333/lojas--omo--produtos--produto1--depoimentos--imagens--felipe-omo1.webp" data-alt="Foto enviada por Felipe Almeida" variant={"source"} size={"source"}><img src="/__l5e/assets-v1/6b00d029-3e6c-43d4-b35f-4d18e543a333/lojas--omo--produtos--produto1--depoimentos--imagens--felipe-omo1.webp" alt="Foto enviada por Felipe Almeida" loading="lazy" width="60" height="60" /></Button>
<Button type="button" aria-label="Ampliar foto 2 de Felipe Almeida" data-photo="/__l5e/assets-v1/cb6017b6-fb86-425a-abaa-93003daeefca/lojas--omo--produtos--produto1--depoimentos--imagens--felipe-omo2.webp" data-alt="Foto enviada por Felipe Almeida" variant={"source"} size={"source"}><img src="/__l5e/assets-v1/cb6017b6-fb86-425a-abaa-93003daeefca/lojas--omo--produtos--produto1--depoimentos--imagens--felipe-omo2.webp" alt="Foto enviada por Felipe Almeida" loading="lazy" width="60" height="60" /></Button>
</div>
</div>
<div className={"review-media reviews-module__rkvcnq__reviewVideo"}></div>
<div className={"review-meta"}><span >{"Item: OMO Lavanderia · 7 L"}</span>
<Button type="button" data-helpful="1" aria-pressed={ctx.helpful["1"]??false} variant={"source"} size={"source"}>{ctx.helpful["1"]?"♥ Útil":"Útil"}</Button>
</div>
</article>
<article data-review="5" hidden={(ctx.reviewFilter!=="all"&&ctx.reviewFilter!=="5")||Math.floor(2/3)!==ctx.reviewPage} className={"review-card"}><div className={"review-card-header"}><div className={"review-author"}><img src="/__l5e/assets-v1/7a8dcb2a-65f2-435c-b9cd-d22e8c0ee667/images--avatares--avatar22.webp" alt="" width="36" height="36" loading="lazy" /><div ><strong >{"Patrícia Nogueira"}</strong>
<span ><b aria-hidden="true">{"·"}</b>
{" Compra verificada"}</span>
</div>
</div>
<small >{"Cliente OMO"}</small>
</div>
<div className={"review-card-rating"}><span role="img" aria-label="5 de 5 estrelas" className={"stars"}><svg width="16" height="16" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="16" height="16" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="16" height="16" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="16" height="16" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="16" height="16" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
</span>
<span >{"Compra confirmada"}</span>
</div>
<div className={"reviews-module__rkvcnq__reviewBody"}><p className={"review-text"}>{"É o melhor sabão líquido que já comprei. Lavo roupas 2 vezes na semana, muitas roupas. Durabilidade para mim é de 3 a 4 meses. Lava super bem, espuma super bem. Custo benefício para mim é ótimo."}</p>
<div className={"review-media reviews-module__rkvcnq__reviewThumbnails"}><Button type="button" aria-label="Ampliar foto 1 de Patrícia Nogueira" data-photo="/__l5e/assets-v1/46be83a8-87c4-4f78-aa28-3f82d3ad9fac/lojas--omo--produtos--produto1--depoimentos--imagens--ugc-maquina.png" data-alt="Foto enviada por Patrícia Nogueira" variant={"source"} size={"source"}><img src="/__l5e/assets-v1/46be83a8-87c4-4f78-aa28-3f82d3ad9fac/lojas--omo--produtos--produto1--depoimentos--imagens--ugc-maquina.png" alt="Foto enviada por Patrícia Nogueira" loading="lazy" width="60" height="60" /></Button>
<Button type="button" aria-label="Ampliar foto 2 de Patrícia Nogueira" data-photo="/__l5e/assets-v1/ec880656-edd2-4dc1-a04e-482c4dc4bdc5/lojas--omo--produtos--produto1--depoimentos--imagens--ugc-maquina2.webp" data-alt="Foto enviada por Patrícia Nogueira" variant={"source"} size={"source"}><img src="/__l5e/assets-v1/ec880656-edd2-4dc1-a04e-482c4dc4bdc5/lojas--omo--produtos--produto1--depoimentos--imagens--ugc-maquina2.webp" alt="Foto enviada por Patrícia Nogueira" loading="lazy" width="60" height="60" /></Button>
</div>
</div>
<div className={"review-media reviews-module__rkvcnq__reviewVideo"}></div>
<div className={"review-meta"}><span >{"Item: OMO Lavanderia · 7 L"}</span>
<Button type="button" data-helpful="2" aria-pressed={ctx.helpful["2"]??false} variant={"source"} size={"source"}>{ctx.helpful["2"]?"♥ Útil":"Útil"}</Button>
</div>
</article>
<article data-review="5" hidden={(ctx.reviewFilter!=="all"&&ctx.reviewFilter!=="5")||Math.floor(3/3)!==ctx.reviewPage} className={"review-card"}><div className={"review-card-header"}><div className={"review-author"}><img src="/__l5e/assets-v1/456b649e-3c5f-4679-9610-02edccd77459/images--avatares--avatar5.webp" alt="" width="36" height="36" loading="lazy" /><div ><strong >{"Gustavo Prado"}</strong>
<span ><b aria-hidden="true">{"·"}</b>
{" Compra verificada"}</span>
</div>
</div>
<small >{"Cliente OMO"}</small>
</div>
<div className={"review-card-rating"}><span role="img" aria-label="5 de 5 estrelas" className={"stars"}><svg width="16" height="16" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="16" height="16" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="16" height="16" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="16" height="16" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="16" height="16" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
</span>
<span >{"Compra confirmada"}</span>
</div>
<div className={"reviews-module__rkvcnq__reviewBody"}><p className={"review-text"}>{"Tirei essa foto assim que o entregador saiu do portão. Confesso que estava desconfiado, achando que podia ser golpe kkk. Mas chegaram os dois galões de omo, bem embalados e ainda lacrados. Agora é testar na próxima lavagem!"}</p>
<div className={"review-media reviews-module__rkvcnq__reviewThumbnails"}><Button type="button" aria-label="Ampliar foto 1 de Gustavo Prado" data-photo="/__l5e/assets-v1/8978f8a8-d905-41d5-81ce-77ff5578dde9/lojas--omo--produtos--produto1--depoimentos--imagens--imagem-omo1.webp" data-alt="Foto enviada por Gustavo Prado" variant={"source"} size={"source"}><img src="/__l5e/assets-v1/8978f8a8-d905-41d5-81ce-77ff5578dde9/lojas--omo--produtos--produto1--depoimentos--imagens--imagem-omo1.webp" alt="Foto enviada por Gustavo Prado" loading="lazy" width="60" height="60" /></Button>
</div>
</div>
<div className={"review-media reviews-module__rkvcnq__reviewVideo"}></div>
<div className={"review-meta"}><span >{"Item: OMO Lavanderia · 7 L"}</span>
<Button type="button" data-helpful="3" aria-pressed={ctx.helpful["3"]??false} variant={"source"} size={"source"}>{ctx.helpful["3"]?"♥ Útil":"Útil"}</Button>
</div>
</article>
<article data-review="5" hidden={(ctx.reviewFilter!=="all"&&ctx.reviewFilter!=="5")||Math.floor(4/3)!==ctx.reviewPage} className={"review-card"}><div className={"review-card-header"}><div className={"review-author"}><img src="/__l5e/assets-v1/ee003b9f-baed-4320-bc36-ede570670f2b/images--avatares--avatar11.webp" alt="" width="36" height="36" loading="lazy" /><div ><strong >{"Ricardo Mendes"}</strong>
<span ><b aria-hidden="true">{"·"}</b>
{" Compra verificada"}</span>
</div>
</div>
<small >{"Cliente OMO"}</small>
</div>
<div className={"review-card-rating"}><span role="img" aria-label="5 de 5 estrelas" className={"stars"}><svg width="16" height="16" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="16" height="16" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="16" height="16" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="16" height="16" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="16" height="16" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
</span>
<span >{"Compra confirmada"}</span>
</div>
<div className={"reviews-module__rkvcnq__reviewBody"}><p className={"review-text"}>{"Caracaa, esse Omo rende demais kkkkkk. Não sei se é porque moro sozinho ou porque não sujo tanta roupa, mas o galão tá durando muito aqui. Gostei bastante, tá aprovado!"}</p>
<div className={"review-media reviews-module__rkvcnq__reviewThumbnails"}><Button type="button" aria-label="Ampliar foto 1 de Ricardo Mendes" data-photo="/__l5e/assets-v1/3e0bdee5-6cf3-400d-bdf0-7e4085671c98/lojas--omo--produtos--produto1--depoimentos--imagens--ricar-omo1.webp" data-alt="Foto enviada por Ricardo Mendes" variant={"source"} size={"source"}><img src="/__l5e/assets-v1/3e0bdee5-6cf3-400d-bdf0-7e4085671c98/lojas--omo--produtos--produto1--depoimentos--imagens--ricar-omo1.webp" alt="Foto enviada por Ricardo Mendes" loading="lazy" width="60" height="60" /></Button>
</div>
</div>
<div className={"review-media reviews-module__rkvcnq__reviewVideo"}></div>
<div className={"review-meta"}><span >{"Item: OMO Lavanderia · 7 L"}</span>
<Button type="button" data-helpful="4" aria-pressed={ctx.helpful["4"]??false} variant={"source"} size={"source"}>{ctx.helpful["4"]?"♥ Útil":"Útil"}</Button>
</div>
</article>
<article data-review="5" hidden={(ctx.reviewFilter!=="all"&&ctx.reviewFilter!=="5")||Math.floor(5/3)!==ctx.reviewPage} className={"review-card"}><div className={"review-card-header"}><div className={"review-author"}><img src="/__l5e/assets-v1/fe016f6d-f2db-453c-91a9-609d7a5ca96d/images--avatares--avatar7.webp" alt="" width="36" height="36" loading="lazy" /><div ><strong >{"Carla Silveira"}</strong>
<span ><b aria-hidden="true">{"·"}</b>
{" Compra verificada"}</span>
</div>
</div>
<small >{"Cliente OMO"}</small>
</div>
<div className={"review-card-rating"}><span role="img" aria-label="5 de 5 estrelas" className={"stars"}><svg width="16" height="16" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="16" height="16" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="16" height="16" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="16" height="16" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="16" height="16" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
</span>
<span >{"Compra confirmada"}</span>
</div>
<div className={"reviews-module__rkvcnq__reviewBody"}><p className={"review-text"}>{"Gente, eu amei essa promoção da Omo kkk chegou rapidinho e já tô usando aqui em casa. Os meninos sujam roupa que só vendo, então esse galão tá me ajudando demais. E rende muito, viu!"}</p>
<div className={"review-media reviews-module__rkvcnq__reviewThumbnails"}><Button type="button" aria-label="Ampliar foto 1 de Carla Silveira" data-photo="/__l5e/assets-v1/becc5501-b051-491d-bd80-0c1a02cc2f25/lojas--omo--produtos--produto1--depoimentos--imagens--carla-omo1.png" data-alt="Foto enviada por Carla Silveira" variant={"source"} size={"source"}><img src="/__l5e/assets-v1/becc5501-b051-491d-bd80-0c1a02cc2f25/lojas--omo--produtos--produto1--depoimentos--imagens--carla-omo1.png" alt="Foto enviada por Carla Silveira" loading="lazy" width="60" height="60" /></Button>
</div>
</div>
<div className={"review-media reviews-module__rkvcnq__reviewVideo"}></div>
<div className={"review-meta"}><span >{"Item: OMO Lavanderia · 7 L"}</span>
<Button type="button" data-helpful="5" aria-pressed={ctx.helpful["5"]??false} variant={"source"} size={"source"}>{ctx.helpful["5"]?"♥ Útil":"Útil"}</Button>
</div>
</article>
<article data-review="5" hidden={(ctx.reviewFilter!=="all"&&ctx.reviewFilter!=="5")||Math.floor(6/3)!==ctx.reviewPage} className={"review-card"}><div className={"review-card-header"}><div className={"review-author"}><img src="/__l5e/assets-v1/81c9d6e3-eb67-44d6-8b21-6c22bc52c06e/images--avatares--avatar15.webp" alt="" width="36" height="36" loading="lazy" /><div ><strong >{"Mariana Costa"}</strong>
<span ><b aria-hidden="true">{"·"}</b>
{" Compra verificada"}</span>
</div>
</div>
<small >{"Cliente OMO"}</small>
</div>
<div className={"review-card-rating"}><span role="img" aria-label="5 de 5 estrelas" className={"stars"}><svg width="16" height="16" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="16" height="16" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="16" height="16" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="16" height="16" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="16" height="16" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
</span>
<span >{"Compra confirmada"}</span>
</div>
<div className={"reviews-module__rkvcnq__reviewBody"}><p className={"review-text"}>{"Deixei os galões lá na área de serviço e agora tô tranquila, tem sabão pro mês todo kkkk. Aqui em casa a roupa não para de aparecer, então é bom não ter que sair correndo pro mercado quando acaba."}</p>
<div className={"review-media reviews-module__rkvcnq__reviewThumbnails"}><Button type="button" aria-label="Ampliar foto 1 de Mariana Costa" data-photo="/__l5e/assets-v1/db46ee5e-d426-44c9-9740-b1fba0b59608/lojas--omo--produtos--produto1--depoimentos--imagens--mari-omo1.webp" data-alt="Foto enviada por Mariana Costa" variant={"source"} size={"source"}><img src="/__l5e/assets-v1/db46ee5e-d426-44c9-9740-b1fba0b59608/lojas--omo--produtos--produto1--depoimentos--imagens--mari-omo1.webp" alt="Foto enviada por Mariana Costa" loading="lazy" width="60" height="60" /></Button>
</div>
</div>
<div className={"review-media reviews-module__rkvcnq__reviewVideo"}></div>
<div className={"review-meta"}><span >{"Item: OMO Lavanderia · 7 L"}</span>
<Button type="button" data-helpful="6" aria-pressed={ctx.helpful["6"]??false} variant={"source"} size={"source"}>{ctx.helpful["6"]?"♥ Útil":"Útil"}</Button>
</div>
</article>
<article data-review="5" hidden={(ctx.reviewFilter!=="all"&&ctx.reviewFilter!=="5")||Math.floor(7/3)!==ctx.reviewPage} className={"review-card"}><div className={"review-card-header"}><div className={"review-author"}><img src="/__l5e/assets-v1/8bcf6c75-b2db-4a09-807c-4be51eadc9f2/images--avatares--avatar13.webp" alt="" width="36" height="36" loading="lazy" /><div ><strong >{"Marcos Souza"}</strong>
<span ><b aria-hidden="true">{"·"}</b>
{" Compra verificada"}</span>
</div>
</div>
<small >{"Cliente OMO"}</small>
</div>
<div className={"review-card-rating"}><span role="img" aria-label="5 de 5 estrelas" className={"stars"}><svg width="16" height="16" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="16" height="16" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="16" height="16" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="16" height="16" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="16" height="16" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
</span>
<span >{"Compra confirmada"}</span>
</div>
<div className={"reviews-module__rkvcnq__reviewBody"}><p className={"review-text"}>{"Comprei o galão de 7 litros e chegou já no dia seguinte. Agora vou testar na primeira lavagem."}</p>
<div className={"review-media reviews-module__rkvcnq__reviewThumbnails"}><Button type="button" aria-label="Ampliar foto 1 de Marcos Souza" data-photo="/__l5e/assets-v1/06fe5466-6579-4ba0-8570-d70bf7a0d983/lojas--omo--produtos--produto1--depoimentos--imagens--marcos-omo1.webp" data-alt="Foto enviada por Marcos Souza" variant={"source"} size={"source"}><img src="/__l5e/assets-v1/06fe5466-6579-4ba0-8570-d70bf7a0d983/lojas--omo--produtos--produto1--depoimentos--imagens--marcos-omo1.webp" alt="Foto enviada por Marcos Souza" loading="lazy" width="60" height="60" /></Button>
</div>
</div>
<div className={"review-media reviews-module__rkvcnq__reviewVideo"}></div>
<div className={"review-meta"}><span >{"Item: OMO Lavanderia · 7 L"}</span>
<Button type="button" data-helpful="7" aria-pressed={ctx.helpful["7"]??false} variant={"source"} size={"source"}>{ctx.helpful["7"]?"♥ Útil":"Útil"}</Button>
</div>
</article>
<article data-review="5" hidden={(ctx.reviewFilter!=="all"&&ctx.reviewFilter!=="5")||Math.floor(8/3)!==ctx.reviewPage} className={"review-card"}><div className={"review-card-header"}><div className={"review-author"}><img src="/__l5e/assets-v1/ba12a9f2-b462-4580-8b5b-fd8fd08282f8/images--avatares--avatar14.webp" alt="" width="36" height="36" loading="lazy" /><div ><strong >{"Juliana Prado"}</strong>
<span ><b aria-hidden="true">{"·"}</b>
{" Compra verificada"}</span>
</div>
</div>
<small >{"Cliente OMO"}</small>
</div>
<div className={"review-card-rating"}><span role="img" aria-label="5 de 5 estrelas" className={"stars"}><svg width="16" height="16" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="16" height="16" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="16" height="16" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="16" height="16" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="16" height="16" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
</span>
<span >{"Compra confirmada"}</span>
</div>
<div className={"reviews-module__rkvcnq__reviewBody"}><p className={"review-text"}>{"Paguei no Pix e recebi o código de rastreio no mesmo dia. Dois dias depois o galão já tava aqui em casa. Já usei pra lavar roupa e gostei bastante do cheiro"}</p>
</div>
<div className={"review-media reviews-module__rkvcnq__reviewVideo"}></div>
<div className={"review-meta"}><span >{"Item: OMO Lavanderia · 7 L"}</span>
<Button type="button" data-helpful="8" aria-pressed={ctx.helpful["8"]??false} variant={"source"} size={"source"}>{ctx.helpful["8"]?"♥ Útil":"Útil"}</Button>
</div>
</article>
<article data-review="5" hidden={(ctx.reviewFilter!=="all"&&ctx.reviewFilter!=="5")||Math.floor(9/3)!==ctx.reviewPage} className={"review-card"}><div className={"review-card-header"}><div className={"review-author"}><img src="/__l5e/assets-v1/0e099b75-663e-4445-881e-f49f5cc9bcb0/images--avatares--avatar17.webp" alt="" width="36" height="36" loading="lazy" /><div ><strong >{"André Bittencourt"}</strong>
<span ><b aria-hidden="true">{"·"}</b>
{" Compra verificada"}</span>
</div>
</div>
<small >{"Cliente OMO"}</small>
</div>
<div className={"review-card-rating"}><span role="img" aria-label="5 de 5 estrelas" className={"stars"}><svg width="16" height="16" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="16" height="16" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="16" height="16" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="16" height="16" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="16" height="16" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
</span>
<span >{"Compra confirmada"}</span>
</div>
<div className={"reviews-module__rkvcnq__reviewBody"}><p className={"review-text"}>{"Na primeira vez comprei só 1 galão pra testar, meio com o pé atrás. Deu tudo certo, aí passei a pegar a caixa com 5. Já é a quarta vez que compro e nunca tive problema."}</p>
</div>
<div className={"review-media reviews-module__rkvcnq__reviewVideo"}></div>
<div className={"review-meta"}><span >{"Item: OMO Lavanderia · 7 L"}</span>
<Button type="button" data-helpful="9" aria-pressed={ctx.helpful["9"]??false} variant={"source"} size={"source"}>{ctx.helpful["9"]?"♥ Útil":"Útil"}</Button>
</div>
</article>
<article data-review="4" hidden={(ctx.reviewFilter!=="all"&&ctx.reviewFilter!=="4")||Math.floor(10/3)!==ctx.reviewPage} className={"review-card"}><div className={"review-card-header"}><div className={"review-author"}><img src="/__l5e/assets-v1/548c1ea4-5ff7-4367-b78b-f430a2b781e4/images--avatares--avatar12.webp" alt="" width="36" height="36" loading="lazy" /><div ><strong >{"Simone Barreto"}</strong>
<span ><b aria-hidden="true">{"·"}</b>
{" Compra verificada"}</span>
</div>
</div>
<small >{"Cliente OMO"}</small>
</div>
<div className={"review-card-rating"}><span role="img" aria-label="4 de 5 estrelas" className={"stars"}><svg width="16" height="16" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="16" height="16" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="16" height="16" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="16" height="16" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
</span>
<span >{"Compra confirmada"}</span>
</div>
<div className={"reviews-module__rkvcnq__reviewBody"}><p className={"review-text"}>{"Chegou um dia depois do prazo, por isso dei 4 estrelas. O galão veio inteiro, sem vazamento, e o sabão é igual ao que eu já usava. Tirando o atraso, deu tudo certo."}</p>
</div>
<div className={"review-media reviews-module__rkvcnq__reviewVideo"}></div>
<div className={"review-meta"}><span >{"Item: OMO Lavanderia · 7 L"}</span>
<Button type="button" data-helpful="10" aria-pressed={ctx.helpful["10"]??false} variant={"source"} size={"source"}>{ctx.helpful["10"]?"♥ Útil":"Útil"}</Button>
</div>
</article>
<article data-review="5" hidden={(ctx.reviewFilter!=="all"&&ctx.reviewFilter!=="5")||Math.floor(11/3)!==ctx.reviewPage} className={"review-card"}><div className={"review-card-header"}><div className={"review-author"}><img src="/__l5e/assets-v1/faf9df8e-69a9-4b15-af20-ed13e700bec1/images--avatares--avatar18.webp" alt="" width="36" height="36" loading="lazy" /><div ><strong >{"Thiago Ramos"}</strong>
<span ><b aria-hidden="true">{"·"}</b>
{" Compra verificada"}</span>
</div>
</div>
<small >{"Cliente OMO"}</small>
</div>
<div className={"review-card-rating"}><span role="img" aria-label="5 de 5 estrelas" className={"stars"}><svg width="16" height="16" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="16" height="16" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="16" height="16" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="16" height="16" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="16" height="16" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
</span>
<span >{"Compra confirmada"}</span>
</div>
<div className={"reviews-module__rkvcnq__reviewBody"}><p className={"review-text"}>{"Recebi na portaria do prédio. Minha preocupação era o galão vazar no caminho e fazer aquela bagunça kkkk, mas chegou muito bem embalado e com a tampa fechada e a caixa sequinha. Deu tudo certo."}</p>
</div>
<div className={"review-media reviews-module__rkvcnq__reviewVideo"}></div>
<div className={"review-meta"}><span >{"Item: OMO Lavanderia · 7 L"}</span>
<Button type="button" data-helpful="11" aria-pressed={ctx.helpful["11"]??false} variant={"source"} size={"source"}>{ctx.helpful["11"]?"♥ Útil":"Útil"}</Button>
</div>
</article>
<article data-review="5" hidden={(ctx.reviewFilter!=="all"&&ctx.reviewFilter!=="5")||Math.floor(12/3)!==ctx.reviewPage} className={"review-card"}><div className={"review-card-header"}><div className={"review-author"}><img src="/__l5e/assets-v1/f176c125-b0e2-4890-8a33-18ade88871a6/images--avatares--avatar8.webp" alt="" width="36" height="36" loading="lazy" /><div ><strong >{"Luciana Ferraz"}</strong>
<span ><b aria-hidden="true">{"·"}</b>
{" Compra verificada"}</span>
</div>
</div>
<small >{"Cliente OMO"}</small>
</div>
<div className={"review-card-rating"}><span role="img" aria-label="5 de 5 estrelas" className={"stars"}><svg width="16" height="16" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="16" height="16" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="16" height="16" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="16" height="16" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="16" height="16" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
</span>
<span >{"Compra confirmada"}</span>
</div>
<div className={"reviews-module__rkvcnq__reviewBody"}><p className={"review-text"}>{"Comprei pra usar nas roupas aqui de casa, mas meu marido é bem enjoado com cheiro kkk. Tirei umas dúvidas antes de pedir e me explicaram tudo direitinho, sem enrolação. Já lavei algumas peças e ele gostou do perfume, então passou no teste!"}</p>
</div>
<div className={"review-media reviews-module__rkvcnq__reviewVideo"}></div>
<div className={"review-meta"}><span >{"Item: OMO Lavanderia · 7 L"}</span>
<Button type="button" data-helpful="12" aria-pressed={ctx.helpful["12"]??false} variant={"source"} size={"source"}>{ctx.helpful["12"]?"♥ Útil":"Útil"}</Button>
</div>
</article>
<article data-review="5" hidden={(ctx.reviewFilter!=="all"&&ctx.reviewFilter!=="5")||Math.floor(13/3)!==ctx.reviewPage} className={"review-card"}><div className={"review-card-header"}><div className={"review-author"}><img src="/__l5e/assets-v1/dfd81615-28a9-420c-853f-5931fd332b41/images--avatares--avatar10.webp" alt="" width="36" height="36" loading="lazy" /><div ><strong >{"Camila Duarte"}</strong>
<span ><b aria-hidden="true">{"·"}</b>
{" Compra verificada"}</span>
</div>
</div>
<small >{"Cliente OMO"}</small>
</div>
<div className={"review-card-rating"}><span role="img" aria-label="5 de 5 estrelas" className={"stars"}><svg width="16" height="16" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="16" height="16" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="16" height="16" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="16" height="16" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="16" height="16" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
</span>
<span >{"Compra confirmada"}</span>
</div>
<div className={"reviews-module__rkvcnq__reviewBody"}><p className={"review-text"}>{"Primeira coisa que fiz quando chegou foi conferir o lote e a validade. Tudo certo. Semana passada peguei umas roupas que estavam guardadas fazia tempo pra lavar e aproveitei pra testar o Omo. Gostei do cheirinho que ficou, agora quero ver quanto tempo esse galão vai durar aqui kkk"}</p>
</div>
<div className={"review-media reviews-module__rkvcnq__reviewVideo"}></div>
<div className={"review-meta"}><span >{"Item: OMO Lavanderia · 7 L"}</span>
<Button type="button" data-helpful="13" aria-pressed={ctx.helpful["13"]??false} variant={"source"} size={"source"}>{ctx.helpful["13"]?"♥ Útil":"Útil"}</Button>
</div>
</article>
<article data-review="5" hidden={(ctx.reviewFilter!=="all"&&ctx.reviewFilter!=="5")||Math.floor(14/3)!==ctx.reviewPage} className={"review-card"}><div className={"review-card-header"}><div className={"review-author"}><img src="/__l5e/assets-v1/18f6a5b4-c8f5-474f-82e1-c6259e913463/images--avatares--avatar9.webp" alt="" width="36" height="36" loading="lazy" /><div ><strong >{"Fernanda Lima"}</strong>
<span ><b aria-hidden="true">{"·"}</b>
{" Compra verificada"}</span>
</div>
</div>
<small >{"Cliente OMO"}</small>
</div>
<div className={"review-card-rating"}><span role="img" aria-label="5 de 5 estrelas" className={"stars"}><svg width="16" height="16" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="16" height="16" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="16" height="16" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="16" height="16" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="16" height="16" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
</span>
<span >{"Compra confirmada"}</span>
</div>
<div className={"reviews-module__rkvcnq__reviewBody"}><p className={"review-text"}>{"Gostei muito desse sabão, sério. Usei uns 200 ml numa máquina no nível alto, fez bastante espuma e o cheiro é maravilhoso! Só achei ele um pouco ralo. E fiquei meio assim com o lacre, porque quando abri não senti ele romper, parecia que já tinha sido aberto. Se melhorarem o lacre e deixarem um pouquinho mais concentrado, pra mim fica perfeito kkk"}</p>
</div>
<div className={"review-media reviews-module__rkvcnq__reviewVideo"}></div>
<div className={"review-meta"}><span >{"Item: OMO Lavanderia · 7 L"}</span>
<Button type="button" data-helpful="14" aria-pressed={ctx.helpful["14"]??false} variant={"source"} size={"source"}>{ctx.helpful["14"]?"♥ Útil":"Útil"}</Button>
</div>
</article>
<article data-review="5" hidden={(ctx.reviewFilter!=="all"&&ctx.reviewFilter!=="5")||Math.floor(15/3)!==ctx.reviewPage} className={"review-card"}><div className={"review-card-header"}><div className={"review-author"}><img src="/__l5e/assets-v1/e7227e98-5895-4a19-9e1d-f1631ed1ddb7/images--avatares--avatar16.webp" alt="" width="36" height="36" loading="lazy" /><div ><strong >{"Rodrigo Peixoto"}</strong>
<span ><b aria-hidden="true">{"·"}</b>
{" Compra verificada"}</span>
</div>
</div>
<small >{"Cliente OMO"}</small>
</div>
<div className={"review-card-rating"}><span role="img" aria-label="5 de 5 estrelas" className={"stars"}><svg width="16" height="16" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="16" height="16" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="16" height="16" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="16" height="16" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="16" height="16" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
</span>
<span >{"Compra confirmada"}</span>
</div>
<div className={"reviews-module__rkvcnq__reviewBody"}><p className={"review-text"}>{"O produto é de qualidade, já bem conhecido, por isso sei que cumpre o que promete."}</p>
</div>
<div className={"review-media reviews-module__rkvcnq__reviewVideo"}></div>
<div className={"review-meta"}><span >{"Item: OMO Lavanderia · 7 L"}</span>
<Button type="button" data-helpful="15" aria-pressed={ctx.helpful["15"]??false} variant={"source"} size={"source"}>{ctx.helpful["15"]?"♥ Útil":"Útil"}</Button>
</div>
</article>
<article data-review="4" hidden={(ctx.reviewFilter!=="all"&&ctx.reviewFilter!=="4")||Math.floor(16/3)!==ctx.reviewPage} className={"review-card"}><div className={"review-card-header"}><div className={"review-author"}><img src="/__l5e/assets-v1/6190443d-38a1-4bd7-8d52-b76a2e7948d9/images--avatares--avatar19.webp" alt="" width="36" height="36" loading="lazy" /><div ><strong >{"Marta Ribeiro"}</strong>
<span ><b aria-hidden="true">{"·"}</b>
{" Compra verificada"}</span>
</div>
</div>
<small >{"Cliente OMO"}</small>
</div>
<div className={"review-card-rating"}><span role="img" aria-label="4 de 5 estrelas" className={"stars"}><svg width="16" height="16" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="16" height="16" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="16" height="16" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="16" height="16" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
</span>
<span >{"Compra confirmada"}</span>
</div>
<div className={"reviews-module__rkvcnq__reviewBody"}><p className={"review-text"}>{"Excelente. Meu esposo gostou muito e o perfume é muito bom. Recomendo muito."}</p>
</div>
<div className={"review-media reviews-module__rkvcnq__reviewVideo"}></div>
<div className={"review-meta"}><span >{"Item: OMO Lavanderia · 7 L"}</span>
<Button type="button" data-helpful="16" aria-pressed={ctx.helpful["16"]??false} variant={"source"} size={"source"}>{ctx.helpful["16"]?"♥ Útil":"Útil"}</Button>
</div>
</article>
</div>
<div className={"pagination"}><Button type="button" data-review-page="-1" disabled={ctx.reviewPage===0} variant={"source"} size={"source"}>{"← Anterior"}</Button>
<span >{"Página 1 de 6"}</span>
<Button type="button" data-review-page="1" disabled={ctx.reviewPage===5} variant={"source"} size={"source"}>{"Próxima →"}</Button>
</div>
<div className={"reviews-module__rkvcnq__photoSection"}><h3 >{"Galeria do Comprador"}</h3>
<div aria-label="Fotos de avaliações" className={"reviews-module__rkvcnq__photoGallery"}><Button type="button" aria-label="Ampliar foto 1 de Eduardo Ranieri" data-photo="/__l5e/assets-v1/549621d0-b9d4-451c-a7fd-d8db53ccbb5b/lojas--omo--produtos--produto1--depoimentos--imagens--img-omo3.webp" data-alt="Foto enviada por Eduardo Ranieri" className={"reviews-module__rkvcnq__galleryPhoto"} variant={"source"} size={"source"}><img src="/__l5e/assets-v1/549621d0-b9d4-451c-a7fd-d8db53ccbb5b/lojas--omo--produtos--produto1--depoimentos--imagens--img-omo3.webp" alt="Foto enviada por Eduardo Ranieri" width="120" height="120" loading="lazy" /><div className={"reviews-module__rkvcnq__photoCaption"}><div ><img src="/__l5e/assets-v1/04ec55fe-aff7-4ee2-8134-95b38031f470/images--avatares--avatar3.webp" alt="" width="16" height="16" loading="lazy" /><span >{"Eduardo Ranieri"}</span>
</div>
<span role="img" aria-label="5 de 5 estrelas" className={"stars"}><svg width="12" height="12" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="12" height="12" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="12" height="12" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="12" height="12" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="12" height="12" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
</span>
</div>
</Button>
<Button type="button" aria-label="Ampliar foto 1 de Felipe Almeida" data-photo="/__l5e/assets-v1/6b00d029-3e6c-43d4-b35f-4d18e543a333/lojas--omo--produtos--produto1--depoimentos--imagens--felipe-omo1.webp" data-alt="Foto enviada por Felipe Almeida" className={"reviews-module__rkvcnq__galleryPhoto"} variant={"source"} size={"source"}><img src="/__l5e/assets-v1/6b00d029-3e6c-43d4-b35f-4d18e543a333/lojas--omo--produtos--produto1--depoimentos--imagens--felipe-omo1.webp" alt="Foto enviada por Felipe Almeida" width="120" height="120" loading="lazy" /><div className={"reviews-module__rkvcnq__photoCaption"}><div ><img src="/__l5e/assets-v1/eb85d7dc-9e99-47a5-980c-02acc82be779/images--avatares--avatar4.webp" alt="" width="16" height="16" loading="lazy" /><span >{"Felipe Almeida"}</span>
</div>
<span role="img" aria-label="5 de 5 estrelas" className={"stars"}><svg width="12" height="12" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="12" height="12" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="12" height="12" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="12" height="12" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="12" height="12" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
</span>
</div>
</Button>
<Button type="button" aria-label="Ampliar foto 2 de Felipe Almeida" data-photo="/__l5e/assets-v1/cb6017b6-fb86-425a-abaa-93003daeefca/lojas--omo--produtos--produto1--depoimentos--imagens--felipe-omo2.webp" data-alt="Foto enviada por Felipe Almeida" className={"reviews-module__rkvcnq__galleryPhoto"} variant={"source"} size={"source"}><img src="/__l5e/assets-v1/cb6017b6-fb86-425a-abaa-93003daeefca/lojas--omo--produtos--produto1--depoimentos--imagens--felipe-omo2.webp" alt="Foto enviada por Felipe Almeida" width="120" height="120" loading="lazy" /><div className={"reviews-module__rkvcnq__photoCaption"}><div ><img src="/__l5e/assets-v1/eb85d7dc-9e99-47a5-980c-02acc82be779/images--avatares--avatar4.webp" alt="" width="16" height="16" loading="lazy" /><span >{"Felipe Almeida"}</span>
</div>
<span role="img" aria-label="5 de 5 estrelas" className={"stars"}><svg width="12" height="12" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="12" height="12" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="12" height="12" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="12" height="12" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="12" height="12" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
</span>
</div>
</Button>
<Button type="button" aria-label="Ampliar foto 1 de Patrícia Nogueira" data-photo="/__l5e/assets-v1/46be83a8-87c4-4f78-aa28-3f82d3ad9fac/lojas--omo--produtos--produto1--depoimentos--imagens--ugc-maquina.png" data-alt="Foto enviada por Patrícia Nogueira" className={"reviews-module__rkvcnq__galleryPhoto"} variant={"source"} size={"source"}><img src="/__l5e/assets-v1/46be83a8-87c4-4f78-aa28-3f82d3ad9fac/lojas--omo--produtos--produto1--depoimentos--imagens--ugc-maquina.png" alt="Foto enviada por Patrícia Nogueira" width="120" height="120" loading="lazy" /><div className={"reviews-module__rkvcnq__photoCaption"}><div ><img src="/__l5e/assets-v1/7a8dcb2a-65f2-435c-b9cd-d22e8c0ee667/images--avatares--avatar22.webp" alt="" width="16" height="16" loading="lazy" /><span >{"Patrícia Nogueira"}</span>
</div>
<span role="img" aria-label="5 de 5 estrelas" className={"stars"}><svg width="12" height="12" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="12" height="12" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="12" height="12" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="12" height="12" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="12" height="12" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
</span>
</div>
</Button>
<Button type="button" aria-label="Ampliar foto 2 de Patrícia Nogueira" data-photo="/__l5e/assets-v1/ec880656-edd2-4dc1-a04e-482c4dc4bdc5/lojas--omo--produtos--produto1--depoimentos--imagens--ugc-maquina2.webp" data-alt="Foto enviada por Patrícia Nogueira" className={"reviews-module__rkvcnq__galleryPhoto"} variant={"source"} size={"source"}><img src="/__l5e/assets-v1/ec880656-edd2-4dc1-a04e-482c4dc4bdc5/lojas--omo--produtos--produto1--depoimentos--imagens--ugc-maquina2.webp" alt="Foto enviada por Patrícia Nogueira" width="120" height="120" loading="lazy" /><div className={"reviews-module__rkvcnq__photoCaption"}><div ><img src="/__l5e/assets-v1/7a8dcb2a-65f2-435c-b9cd-d22e8c0ee667/images--avatares--avatar22.webp" alt="" width="16" height="16" loading="lazy" /><span >{"Patrícia Nogueira"}</span>
</div>
<span role="img" aria-label="5 de 5 estrelas" className={"stars"}><svg width="12" height="12" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="12" height="12" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="12" height="12" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="12" height="12" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="12" height="12" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
</span>
</div>
</Button>
<Button type="button" aria-label="Ampliar foto 1 de Gustavo Prado" data-photo="/__l5e/assets-v1/8978f8a8-d905-41d5-81ce-77ff5578dde9/lojas--omo--produtos--produto1--depoimentos--imagens--imagem-omo1.webp" data-alt="Foto enviada por Gustavo Prado" className={"reviews-module__rkvcnq__galleryPhoto"} variant={"source"} size={"source"}><img src="/__l5e/assets-v1/8978f8a8-d905-41d5-81ce-77ff5578dde9/lojas--omo--produtos--produto1--depoimentos--imagens--imagem-omo1.webp" alt="Foto enviada por Gustavo Prado" width="120" height="120" loading="lazy" /><div className={"reviews-module__rkvcnq__photoCaption"}><div ><img src="/__l5e/assets-v1/456b649e-3c5f-4679-9610-02edccd77459/images--avatares--avatar5.webp" alt="" width="16" height="16" loading="lazy" /><span >{"Gustavo Prado"}</span>
</div>
<span role="img" aria-label="5 de 5 estrelas" className={"stars"}><svg width="12" height="12" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="12" height="12" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="12" height="12" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="12" height="12" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="12" height="12" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
</span>
</div>
</Button>
<Button type="button" aria-label="Ampliar foto 1 de Ricardo Mendes" data-photo="/__l5e/assets-v1/3e0bdee5-6cf3-400d-bdf0-7e4085671c98/lojas--omo--produtos--produto1--depoimentos--imagens--ricar-omo1.webp" data-alt="Foto enviada por Ricardo Mendes" className={"reviews-module__rkvcnq__galleryPhoto"} variant={"source"} size={"source"}><img src="/__l5e/assets-v1/3e0bdee5-6cf3-400d-bdf0-7e4085671c98/lojas--omo--produtos--produto1--depoimentos--imagens--ricar-omo1.webp" alt="Foto enviada por Ricardo Mendes" width="120" height="120" loading="lazy" /><div className={"reviews-module__rkvcnq__photoCaption"}><div ><img src="/__l5e/assets-v1/ee003b9f-baed-4320-bc36-ede570670f2b/images--avatares--avatar11.webp" alt="" width="16" height="16" loading="lazy" /><span >{"Ricardo Mendes"}</span>
</div>
<span role="img" aria-label="5 de 5 estrelas" className={"stars"}><svg width="12" height="12" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="12" height="12" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="12" height="12" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="12" height="12" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="12" height="12" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
</span>
</div>
</Button>
<Button type="button" aria-label="Ampliar foto 1 de Carla Silveira" data-photo="/__l5e/assets-v1/becc5501-b051-491d-bd80-0c1a02cc2f25/lojas--omo--produtos--produto1--depoimentos--imagens--carla-omo1.png" data-alt="Foto enviada por Carla Silveira" className={"reviews-module__rkvcnq__galleryPhoto"} variant={"source"} size={"source"}><img src="/__l5e/assets-v1/becc5501-b051-491d-bd80-0c1a02cc2f25/lojas--omo--produtos--produto1--depoimentos--imagens--carla-omo1.png" alt="Foto enviada por Carla Silveira" width="120" height="120" loading="lazy" /><div className={"reviews-module__rkvcnq__photoCaption"}><div ><img src="/__l5e/assets-v1/fe016f6d-f2db-453c-91a9-609d7a5ca96d/images--avatares--avatar7.webp" alt="" width="16" height="16" loading="lazy" /><span >{"Carla Silveira"}</span>
</div>
<span role="img" aria-label="5 de 5 estrelas" className={"stars"}><svg width="12" height="12" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="12" height="12" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="12" height="12" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="12" height="12" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="12" height="12" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
</span>
</div>
</Button>
<Button type="button" aria-label="Ampliar foto 1 de Mariana Costa" data-photo="/__l5e/assets-v1/db46ee5e-d426-44c9-9740-b1fba0b59608/lojas--omo--produtos--produto1--depoimentos--imagens--mari-omo1.webp" data-alt="Foto enviada por Mariana Costa" className={"reviews-module__rkvcnq__galleryPhoto"} variant={"source"} size={"source"}><img src="/__l5e/assets-v1/db46ee5e-d426-44c9-9740-b1fba0b59608/lojas--omo--produtos--produto1--depoimentos--imagens--mari-omo1.webp" alt="Foto enviada por Mariana Costa" width="120" height="120" loading="lazy" /><div className={"reviews-module__rkvcnq__photoCaption"}><div ><img src="/__l5e/assets-v1/81c9d6e3-eb67-44d6-8b21-6c22bc52c06e/images--avatares--avatar15.webp" alt="" width="16" height="16" loading="lazy" /><span >{"Mariana Costa"}</span>
</div>
<span role="img" aria-label="5 de 5 estrelas" className={"stars"}><svg width="12" height="12" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="12" height="12" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="12" height="12" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="12" height="12" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="12" height="12" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
</span>
</div>
</Button>
<Button type="button" aria-label="Ampliar foto 1 de Marcos Souza" data-photo="/__l5e/assets-v1/06fe5466-6579-4ba0-8570-d70bf7a0d983/lojas--omo--produtos--produto1--depoimentos--imagens--marcos-omo1.webp" data-alt="Foto enviada por Marcos Souza" className={"reviews-module__rkvcnq__galleryPhoto"} variant={"source"} size={"source"}><img src="/__l5e/assets-v1/06fe5466-6579-4ba0-8570-d70bf7a0d983/lojas--omo--produtos--produto1--depoimentos--imagens--marcos-omo1.webp" alt="Foto enviada por Marcos Souza" width="120" height="120" loading="lazy" /><div className={"reviews-module__rkvcnq__photoCaption"}><div ><img src="/__l5e/assets-v1/8bcf6c75-b2db-4a09-807c-4be51eadc9f2/images--avatares--avatar13.webp" alt="" width="16" height="16" loading="lazy" /><span >{"Marcos Souza"}</span>
</div>
<span role="img" aria-label="5 de 5 estrelas" className={"stars"}><svg width="12" height="12" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="12" height="12" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="12" height="12" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="12" height="12" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
<svg width="12" height="12" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m25.22 2.72.12.06c1 .6 1.4 1.9 1.82 2.9l4.12 9.92.1.24.26.02 10.7.86c1.1.09 2.45.06 3.33.83.66.63.97 1.5.85 2.42-.19 1.2-1.36 2.01-2.22 2.76l-8.16 6.98-.2.17.06.25 2.5 10.45c.24 1.07.7 2.35.23 3.41a2.79 2.79 0 0 1-2.04 1.56c-1.2.2-2.33-.67-3.3-1.26l-9.17-5.6-.22-.13-.22.13-9.17 5.6c-.93.57-2.01 1.4-3.17 1.28a2.78 2.78 0 0 1-2.11-1.45c-.56-1.09-.09-2.44.18-3.54L12 30.13l.06-.25-.2-.17-8.15-6.98c-.84-.72-1.95-1.5-2.2-2.63-.19-.95.12-1.88.82-2.55.88-.77 2.24-.74 3.33-.83l10.7-.86.26-.02.1-.24 4.12-9.91c.44-1.05.85-2.42 1.94-2.97a2.8 2.8 0 0 1 2.44 0Z"></path>
</svg>
</span>
</div>
</Button>
</div>
</div>
</section>

<section className={"section-pad product-about"}>
<h2 >{"Sobre este produto"}</h2>

<details open className={"product-about-section"}>
<summary ><span >{"Detalhes"}</span>
<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9 5 7 7-7 7"></path>
</svg>
</summary>

<div className={"product-about-content"}>
<dl className={"spec-grid product-specifications"}>
<div ><dt >{"Categoria"}</dt>
<dd >{"Lavanderia"}</dd>
</div>

<div ><dt >{"Marca"}</dt>
<dd >{"OMO"}</dd>
</div>

<div ><dt >{"Produto"}</dt>
<dd >{"Lava Roupas Líquido OMO"}</dd>
</div>

<div ><dt >{"Volume por galão"}</dt>
<dd >{"7 litros"}</dd>
</div>

<div className={"spec-span"}><dt >{"Conteúdo do kit"}</dt>
<dd data-live-spec="">{ctx.kit.spec}</dd>
</div>

<div className={"spec-span"}><dt >{"Tecnologia"}</dt>
<dd >{"Nanoenzimática"}</dd>
</div>

</dl>

<div className={"spec-highlights"}>
<div ><strong >{"Cuidado com as roupas"}</strong>
<span >{"Limpeza na rotina de lavagem"}</span>
</div>

<div ><strong >{"Limpeza profissional"}</strong>
<span >{"Fórmula nanoenzimática"}</span>
</div>

<div ><strong data-live-volume="">{ctx.kit.volume}</strong>
<span data-live-spec="">{ctx.kit.spec}</span>
</div>

</div>

<details className={"details-card"}>
<summary >{"Ver ficha técnica completa "}<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="m9 6 6 6-6 6"></path>
</svg>
</summary>

<div className={"spec-product"}>
<img data-kit-image="" src="/__l5e/assets-v1/b3dcc11f-d002-4d64-ac1a-22d62463b512/lojas--omo--produtos--produto1--imagens--kit3-600.webp" alt="Pague 2, Leve 3" width="72" height="72" />
<span >{"OMO Lavanderia 7L — "}<span data-live-title="">{ctx.kit.title}</span>
</span>

</div>

<dl className={"technical-sheet"}>
<div ><dt >{"Marca"}</dt>
<dd >{"OMO"}</dd>
</div>

<div ><dt >{"Apresentação"}</dt>
<dd >{"Galões de lava-roupas líquido, com 7 litros cada"}</dd>
</div>

<div ><dt >{"Conteúdo da embalagem"}</dt>
<dd data-live-spec="">{ctx.kit.spec}</dd>
</div>

<div ><dt >{"Linha"}</dt>
<dd >{"Lavanderia Profissional"}</dd>
</div>

<div ><dt >{"Tipo"}</dt>
<dd >{"Sabão líquido para lavar roupas"}</dd>
</div>

<div ><dt >{"Tecnologia"}</dt>
<dd >{"Nanoenzimática"}</dd>
</div>

<div ><dt >{"Utilização"}</dt>
<dd >{"Lavagem de roupas conforme as instruções do rótulo"}</dd>
</div>

<div ><dt >{"Dosagem"}</dt>
<dd >{"Seguir o rótulo, a carga de roupas e o nível de sujeira"}</dd>
</div>

<div ><dt >{"Separação das peças"}</dt>
<dd >{"Separar roupas brancas das coloridas"}</dd>
</div>

<div ><dt >{"Cuidados com os tecidos"}</dt>
<dd >{"Respeitar as instruções da etiqueta de cada peça"}</dd>
</div>

<div ><dt >{"Secagem"}</dt>
<dd >{"Secar em local arejado"}</dd>
</div>

<div ><dt >{"Validade e lote"}</dt>
<dd >{"Consultar a embalagem do produto"}</dd>
</div>

<div ><dt >{"Volume total"}</dt>
<dd data-live-volume="">{ctx.kit.volume}</dd>
</div>

<div ><dt >{"Pagamento"}</dt>
<dd >{"PIX"}</dd>
</div>

<div ><dt >{"Opções disponíveis"}</dt>
<dd >{"1, 3 ou 5 galões de 7 litros"}</dd>
</div>

</dl>

</details>

</div>

</details>

<details open className={"product-about-section"}>
<summary ><span >{"Descrição do produto"}</span>
<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9 5 7 7-7 7"></path>
</svg>
</summary>

<div className={"product-about-content"}>
<p >{"OMO Pro Lavanderia Profissional deixa as roupas impecáveis, removendo as manchas mais difíceis desde a primeira lavagem. A fórmula deste sabão líquido foi desenvolvida com tecnologia avançada, que proporciona uma limpeza eficaz e cuida das roupas. O detergente líquido OMO Pro tem um perfume exclusivo que dura muito tempo, mantendo as cores e os tecidos das roupas, sejam elas delicadas ou pesadas. Além disso, sua espuma de alta performance atua na remoção de manchas desde a primeira lavagem. Este produto é ideal para lavanderias profissionais, oferecendo poder de limpeza para roupas delicadas e pesadas. Com alto rendimento, a embalagem de 7 litros rende até 70 lavagens, correspondendo a 462 quilos de roupas limpas e sem manchas. OMO Pro Lavanderia Profissional higieniza as peças e elimina o mau odor, sendo ideal para altas demandas. Sua fórmula contém ingredientes biodegradáveis, contribuindo para a preservação de rios e oceanos, além de economizar água, pois necessita de apenas um enxágue. O sabão líquido tem ativo concentrado, o que reflete o cuidado com o planeta, reduzindo a emissão de CO² e a poluição. O produto deve ser mantido fora do alcance de crianças e animais domésticos. Recomenda-se ler o rótulo antes de usar o produto."}</p>

<p className={"product-about-usage"}>{"Estamos no mercado varejista e atacadista desde 2018, com produtos de higiene, limpeza e descartáveis."}</p>

</div>

</details>

</section>

</main>

<section id="mixmor" className={"mx-pdp"}>
<div className={"mx-seller"}>
<span className={"mx-logo"}><img src="/__l5e/assets-v1/5460e908-55de-4b37-af25-1608aa8d6e56/lojas--mixmor--marca.png" alt="Mix Mor" /><small >{"Lojas Oficiais"}</small>
</span>

<div >
<strong >{"Mix Mor"}</strong>

<p >{"Ativo há 6 minutos"}</p>

</div>

<Button type="button" data-open-shop="" className={"mx-go"} variant={"source"} size={"source"}>{"Ver loja"}</Button>

</div>

<div className={"mx-metrics"}>
<div ><b >{"4,9"}</b>
<span >{"Avaliação"}</span>
</div>

<div ><b >{"1,2mil"}</b>
<span >{"Produtos"}</span>
</div>

<div ><b >{"58%"}</b>
<span >{"Tempo de resposta"}</span>
</div>

</div>

<div className={"mx-same"}>
<header ><span >{"Da Mesma Loja"}</span>
<span aria-hidden="true">{"›"}</span>
</header>

<div className={"mx-row"}>
<article className={"mx-card"}>
<div className={"mx-photo"}><img src="/__l5e/assets-v1/94b54170-7551-4610-a7fa-060948e82ab3/lojas--mixmor--valvula.webp" alt="Válvula pump" /><Button type="button" data-shop-add="valvula" aria-label="Adicionar Válvula pump" className={"mx-plus"} variant={"source"} size={"source"}><span >{"+"}</span>
</Button>
</div>

<p >{"Válvula pump"}</p>

<strong >{"R$ 28,90"}</strong>

<em ><u >{"★ 4.9"}</u>
{" | 1mil+ Vendido(s)"}</em>

</article>

<article className={"mx-card"}>
<div className={"mx-photo"}><img src="/__l5e/assets-v1/56806b06-528b-4c31-b07b-3fc1f3a0ef30/lojas--mixmor--alecrim.webp" alt="Limpador Alecrim" /><Button type="button" data-shop-add="alecrim" aria-label="Adicionar Limpador Alecrim" className={"mx-plus"} variant={"source"} size={"source"}><span >{"+"}</span>
</Button>
</div>

<p >{"Limpador Alecrim"}</p>

<strong >{"R$ 16,15"}</strong>

<em ><u >{"★ 4.9"}</u>
{" | 214 Vendido(s)"}</em>

</article>

<article className={"mx-card"}>
<div className={"mx-photo"}><img src="/__l5e/assets-v1/d3feeee6-4290-4d1e-a94c-0be2a20d3037/lojas--mixmor--kit-lava.webp" alt="Kit Lava Roupas" /><Button type="button" data-shop-add="kit-lav" aria-label="Adicionar Kit Lava Roupas" className={"mx-plus"} variant={"source"} size={"source"}><span >{"+"}</span>
</Button>
</div>

<p >{"Kit Lava Roupas"}</p>

<strong >{"R$ 54,59"}</strong>

<em ><u >{"★ 5.0"}</u>
{" | 12 Vendido(s)"}</em>

</article>

</div>

</div>

<p className={"mx-legal"}>{"© 2026 Mix Mor"}</p>

</section>

<div id="shop-view" className={"shop-view"} hidden={!ctx.shopOpen}>
<div className={"mx-top"}>
<div className={"mx-searchrow"}>
<Button type="button" data-close-shop="" aria-label="Voltar" className={"mx-back"} variant={"source"} size={"source"}>
<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M15 18 9 12l6-6"></path>
</svg>

</Button>

<Button type="button" data-open-search="" className={"mx-search"} variant={"source"} size={"source"}><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="7"></circle>
<path d="m20 20-3.5-3.5"></path>
</svg>
{" Buscar na loja"}</Button>

<Button type="button" data-open-cart="" aria-label="Abrir sacola" className={"mx-iconbtn"} variant={"source"} size={"source"}>
<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M6 7h12l-1 13H7L6 7zm3-3h6l1 3H8l1-3z"></path>
</svg>

<span className={"bag-count"} hidden={ctx.count===0}>{ctx.count}</span>

</Button>

</div>

<div className={"mx-id"}>
<span className={"mx-logo"}><img src="/__l5e/assets-v1/46027456-70ea-4585-9f4a-85c84469229e/lojas--mixmor--logo.webp" alt="Mix Mor" /></span>

<div >
<strong >{"Mix Mor ›"}</strong>

<p ><u >{"★ 4.9"}</u>
{"  |  137,2mil Seguidores"}</p>

</div>

<div className={"mx-id-actions"}>
<Button type="button" data-shop-follow="" variant={"source"} size={"source"}>{ctx.following?"Seguindo":"+ Seguir"}</Button>

<Button type="button" data-open-sheet="chat-sheet" variant={"source"} size={"source"}>{"Chat"}</Button>

</div>

</div>

</div>

<div className={"mx-tabs"}>
<Button type="button" data-shop-tab="comprar" className={cn(ctx.shopTab==="comprar"&&"on")} aria-pressed={ctx.shopTab==="comprar"} variant={"source"} size={"source"}>{"Comprar"}</Button>

<Button type="button" data-shop-tab="produtos" className={cn(ctx.shopTab==="produtos"&&"on")} aria-pressed={ctx.shopTab==="produtos"} variant={"source"} size={"source"}>{"Produtos"}</Button>

<Button type="button" data-shop-tab="categorias" className={cn(ctx.shopTab==="categorias"&&"on")} aria-pressed={ctx.shopTab==="categorias"} variant={"source"} size={"source"}>{"Categorias"}</Button>

<Button type="button" data-shop-tab="clube" className={cn(ctx.shopTab==="clube"&&"on")} aria-pressed={ctx.shopTab==="clube"} variant={"source"} size={"source"}>{"Clube"}</Button>

<Button type="button" data-open-sheet="chat-sheet" aria-label="Chat" className={"mx-iconbtn"} variant={"source"} size={"source"}>
<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M21 12a8 8 0 0 1-8 8H7l-4 3V12a8 8 0 1 1 18 0Z"></path>
</svg>

</Button>

<Button type="button" data-open-cart="" aria-label="Abrir sacola" className={"mx-iconbtn"} variant={"source"} size={"source"}>
<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M6 7h12l-1 13H7L6 7zm3-3h6l1 3H8l1-3z"></path>
</svg>

</Button>

</div>

<p id="shop-toast" hidden className={"mx-toast"}></p>

<div data-shop-panel="comprar" hidden={ctx.shopTab!=="comprar"}>
<article className={"mx-live"}>
<div className={"mx-live-thumb"}></div>

<div ><b >{"OFERTAS DO DIA #83"}</b>
<small >{"amanhã 07:30"}</small>
</div>

<Button type="button" data-shop-live="" variant={"source"} size={"source"}>{ctx.live?"Inscrito":"Inscrever-se"}</Button>

</article>

<p className={"mx-more"}>{"Mais eventos ao vivo ›"}</p>

<section className={"mx-block"}>
<h3 ><i >{"▶▶"}</i>
{" Recomendado para você"}</h3>

<div data-shop-group="reco" className={"mx-scroll"}><ProductGrid group="reco" /></div>

</section>

<section className={"mx-block"}>
<h3 ><i >{"▶▶"}</i>
{" Preço Imperdível"}</h3>

<div data-shop-group="preco" className={"mx-grid"}><ProductGrid group="preco" /></div>

</section>

<section className={"mx-block"}>
<h3 ><i >{"▶▶"}</i>
{" Maiores Vendas"}</h3>

<div data-shop-group="vendas" className={"mx-grid"}><ProductGrid group="vendas" /></div>

</section>

<div className={"mx-banner"}>
<img src="/__l5e/assets-v1/65e635e1-2f93-4271-b605-ae3583bf9c7c/lojas--mixmor--ofertas.jpg" alt="Mix Mor — Corra e garanta as melhores ofertas" />
</div>

<section className={"mx-block"}>
<h3 ><i >{"▶▶"}</i>
{" Categorias"}</h3>

<div className={"mx-cats"}>
<Button type="button" data-shop-cat="roupa" variant={"source"} size={"source"}><img src="/__l5e/assets-v1/4b1a4fe4-acfb-4253-a195-1f553dca0147/lojas--mixmor--omo-po.webp" alt="" />{"Alta qualidade"}</Button>

<Button type="button" data-shop-cat="casa" variant={"source"} size={"source"}><img src="/__l5e/assets-v1/0ea074d4-08c8-4f83-91bb-e0423298b1cb/lojas--mixmor--ola-orig.webp" alt="" />{"Cuidados com a casa"}</Button>

<Button type="button" data-shop-cat="saude" variant={"source"} size={"source"}><img src="/__l5e/assets-v1/c4636e16-4c28-4b56-acc6-89b82ae554f6/lojas--mixmor--colgate.webp" alt="" />{"Saúde bucal"}</Button>

<Button type="button" data-shop-cat="roupa" variant={"source"} size={"source"}><img src="/__l5e/assets-v1/4e21f4e4-2171-4c09-98a5-19e86a41c2a1/lojas--mixmor--omo-po-56.webp" alt="" />{"Cuidados com a roupa"}</Button>

<Button type="button" data-shop-cat="casa" variant={"source"} size={"source"}><img src="/__l5e/assets-v1/3fb1541e-73a4-4e42-8059-3d512228166e/lojas--mixmor--protex.webp" alt="" />{"Banho e cuidados"}</Button>

<Button type="button" data-shop-cat="casa" variant={"source"} size={"source"}><img src="/__l5e/assets-v1/5d0274ac-304a-4383-b93e-c8796924cf4c/lojas--mixmor--cafe.webp" alt="" />{"Alimentos e bebidas"}</Button>

<Button type="button" data-shop-cat="casa" variant={"source"} size={"source"}><img src="/__l5e/assets-v1/4f832106-db37-415b-82af-b4b99c55a5c2/lojas--mixmor--mop.webp" alt="" />{"Acessórios para casa"}</Button>

<Button type="button" data-shop-cat="casa" variant={"source"} size={"source"}><img src="/__l5e/assets-v1/3b45cd19-ea15-4c7e-b2fb-40c00124bd2e/lojas--mixmor--cloro.webp" alt="" />{"Cuidados com a piscina"}</Button>

</div>

</section>

</div>

<div data-shop-panel="produtos" hidden={ctx.shopTab!=="produtos"}>
<section className={"mx-block"}>
<h3 id="shop-filter-title">{"Produtos"}</h3>

<div data-shop-group="all" className={"mx-grid"}><ProductGrid group="all" /></div>

</section>

</div>

<div data-shop-panel="categorias" hidden={ctx.shopTab!=="categorias"}>
<section className={"mx-block"}>
<h3 ><i >{"▶▶"}</i>
{" Categorias"}</h3>

<div className={"mx-cats"}>
<Button type="button" data-shop-cat="roupa" variant={"source"} size={"source"}><img src="/__l5e/assets-v1/4b1a4fe4-acfb-4253-a195-1f553dca0147/lojas--mixmor--omo-po.webp" alt="" />{"Alta qualidade"}</Button>

<Button type="button" data-shop-cat="casa" variant={"source"} size={"source"}><img src="/__l5e/assets-v1/0ea074d4-08c8-4f83-91bb-e0423298b1cb/lojas--mixmor--ola-orig.webp" alt="" />{"Cuidados com a casa"}</Button>

<Button type="button" data-shop-cat="saude" variant={"source"} size={"source"}><img src="/__l5e/assets-v1/c4636e16-4c28-4b56-acc6-89b82ae554f6/lojas--mixmor--colgate.webp" alt="" />{"Saúde bucal"}</Button>

<Button type="button" data-shop-cat="roupa" variant={"source"} size={"source"}><img src="/__l5e/assets-v1/4e21f4e4-2171-4c09-98a5-19e86a41c2a1/lojas--mixmor--omo-po-56.webp" alt="" />{"Cuidados com a roupa"}</Button>

<Button type="button" data-shop-cat="casa" variant={"source"} size={"source"}><img src="/__l5e/assets-v1/3fb1541e-73a4-4e42-8059-3d512228166e/lojas--mixmor--protex.webp" alt="" />{"Banho e cuidados"}</Button>

<Button type="button" data-shop-cat="casa" variant={"source"} size={"source"}><img src="/__l5e/assets-v1/5d0274ac-304a-4383-b93e-c8796924cf4c/lojas--mixmor--cafe.webp" alt="" />{"Alimentos e bebidas"}</Button>

<Button type="button" data-shop-cat="casa" variant={"source"} size={"source"}><img src="/__l5e/assets-v1/4f832106-db37-415b-82af-b4b99c55a5c2/lojas--mixmor--mop.webp" alt="" />{"Acessórios para casa"}</Button>

<Button type="button" data-shop-cat="casa" variant={"source"} size={"source"}><img src="/__l5e/assets-v1/3b45cd19-ea15-4c7e-b2fb-40c00124bd2e/lojas--mixmor--cloro.webp" alt="" />{"Cuidados com a piscina"}</Button>

</div>

</section>

</div>

<div data-shop-panel="clube" hidden={ctx.shopTab!=="clube"}>
<section className={"mx-club"}>
<h3 >{"Clube Mix Mor"}</h3>

<p >{"Siga a loja para ver as ofertas do dia. Os produtos entram na sacola pelo botão +."}</p>

</section>

</div>

<nav aria-label="Compra da loja" className={"mx-shopbar"}>
<Button type="button" data-open-sheet="chat-sheet" aria-label="Conversar agora" className={"shp-bar-ico"} variant={"source"} size={"source"}>
<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M6 17.5 4 20V6.5A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5v8A2.5 2.5 0 0 1 17.5 17H8z"></path>
</svg>

</Button>

<Button type="button" data-open-cart="" aria-label="Ver sacola" className={"shp-bar-ico"} variant={"source"} size={"source"}>
<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><path d="M6 7h12l-1 13H7L6 7Z"></path>
<path d="M9 7a3 3 0 0 1 6 0"></path>
</svg>

<span className={"bag-count"} hidden={ctx.count===0}>{ctx.count}</span>

</Button>

<Button type="button" data-shop-buy="" className={"mx-shopbar-buy"} variant={"source"} size={"source"}>
<strong data-shop-buy-label="">{"Compre agora"}</strong>

</Button>

</nav>

</div>

<div id="shp-find" className={"shp-find"} hidden={ctx.panel!=="search"}>
<div className={"shp-find-bar"}>
<Button type="button" data-close-search="" aria-label="Voltar" variant={"source"} size={"source"}>
<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M15 5 8 12l7 7"></path>
</svg>

</Button>

<input id="shp-find-input" type="search" placeholder="Buscar na loja" autoComplete="off" enterKeyHint="search" value={ctx.search} onChange={(e)=>ctx.setSearch(e.target.value)} />
</div>

<div id="shp-find-results"><SearchResults /></div>

<Button type="button" data-close-search="" aria-label="Fechar busca" className={"shp-find-dim"} variant={"source"} size={"source"}></Button>

</div>

<nav id="buybar" aria-label="Ações do produto" className={"product-purchase-bar-module__IK5SXq__bar"}>
<Button type="button" data-open-sheet="chat-sheet" aria-label="Conversar agora" className={"shp-bar-ico"} variant={"source"} size={"source"}>
<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M6 17.5 4 20V6.5A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5v8A2.5 2.5 0 0 1 17.5 17H8z"></path>
</svg>

</Button>

<Button type="button" data-open-cart="" aria-label="Abrir sacola" className={"shp-bar-ico"} variant={"source"} size={"source"}>
<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><path d="M6 7h12l-1 13H7L6 7Z"></path>
<path d="M9 7a3 3 0 0 1 6 0"></path>
</svg>

<span id="bag-count" className={"bag-count"} hidden={ctx.count===0}>{ctx.count}</span>

</Button>

<Button type="button" data-buy-now="" className={"product-purchase-bar-module__IK5SXq__buyNow"} variant={"source"} size={"source"}>
<strong >{"Compre agora"}</strong>

<span data-buy-line="">{money(ctx.kit.price)} | Frete <span className="source-free-text">grátis</span></span>

</Button>

</nav>

</div>

<div id="protect-sheet" className={"sheet"} hidden={ctx.panel!=="protect"}>
<div className={"customer-protections-module__vxuQzG__sheet"}>
<svg width="176" height="210" viewBox="0 0 176 210" fill="none" aria-hidden="true" className={"customer-protections-module__vxuQzG__watermark"}><path d="M88 8C64 25 43 31 12 34v60c0 53 34 87 76 108 42-21 76-55 76-108V34C133 31 112 25 88 8Z" stroke="currentColor" opacity=".08"></path>
<path d="M88 20C65 35 48 40 23 43v51c0 46 28 76 65 96 37-20 65-50 65-96V43c-25-3-42-8-65-23Z" stroke="currentColor" opacity=".08"></path>
<path d="M88 33C68 46 53 50 35 53v41c0 37 22 63 53 82 31-19 53-45 53-82V53c-18-3-33-7-53-20Z" fill="currentColor" opacity=".09"></path>
<path d="m63 103 18 19 32-43" strokeWidth="10" strokeLinecap="round" strokeLinejoin="round" opacity=".8" className={"source-inline-167"}></path>
</svg>

<div className={"customer-protections-module__vxuQzG__header"}>
<h2 id="protect-title">{"Proteção do cliente"}</h2>

<Button type="button" data-close-sheet="" aria-label="Fechar proteção do cliente" className={"customer-protections-module__vxuQzG__close"} variant={"source"} size={"source"}><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m18 6-12 12M6 6l12 12"></path>
</svg>
</Button>

</div>

<div className={"customer-protections-module__vxuQzG__content"}>
<section aria-labelledby="protect-returns" className={"customer-protections-module__vxuQzG__detail"}>
<span className={"customer-protections-module__vxuQzG__detailIcon"}><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 2h14l3 7H2l3-7ZM2 11h20v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-9Z" fill="currentColor" stroke="none"></path>
<path d="M12 2v7" strokeWidth="1.8" className={"source-inline-168"}></path>
<path d="m10 13-3 3 3 3m-3-3h7a2.5 2.5 0 0 1 0 5h-2" strokeWidth="1.8" className={"source-inline-169"}></path>
</svg>
</span>

<div >
<h3 id="protect-returns">{"Devoluções gratuitas em 30 dias"}</h3>

<p >{"Você pode solicitar a devolução gratuita em até 30 dias após receber o produto. Os Termos e Condições se aplicam."}</p>

<Button type="button" data-close-sheet="" data-open-sheet="chat-sheet" className={"customer-protections-module__vxuQzG__detailLink"} variant={"source"} size={"source"}>{"Saiba como solicitar um reembolso"}</Button>

</div>

</section>

<section aria-labelledby="protect-payment" className={"customer-protections-module__vxuQzG__detail"}>
<span className={"customer-protections-module__vxuQzG__detailIcon"}><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="2" y="4" width="20" height="16" rx="2" fill="currentColor" stroke="none"></rect>
<path d="M4 8h16m-9 7 2 2 4-5" strokeWidth="1.8" className={"source-inline-170"}></path>
</svg>
</span>

<div >
<h3 id="protect-payment">{"Pagamento seguro"}</h3>

<p >{"Para garantir a segurança, as informações do seu pagamento são criptografadas e protegidas contra acesso não autorizado."}</p>

<p >{"Esta loja não vende, aluga ou cede suas informações pessoais a terceiros para fins de marketing."}</p>

<p >{"Aceitamos pagamento via:"}</p>

<span className={"customer-protections-module__vxuQzG__paymentMethod"}><img src="/__l5e/assets-v1/f1653b52-19e9-488e-8e9a-e60fcb39260a/images--icons--pix-logo.webp" width="24" height="24" alt="" />{"PIX"}</span>

<p >{"Consulte os "}<a href="#loja" data-close-sheet="" className={"customer-protections-module__vxuQzG__inlineLink"}>{"Termos e Condições"}</a>
{" para saber como seus dados pessoais são tratados."}</p>

</div>

</section>

<section aria-labelledby="protect-punctuality" className={"customer-protections-module__vxuQzG__detail"}>
<span className={"customer-protections-module__vxuQzG__detailIcon"}><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3.2 10a9 9 0 1 1 2.3 8.2" strokeWidth="2.5"></path>
<path d="m.5 8 3 6 4-5" fill="currentColor" stroke="none"></path>
<path d="M14.5 8h-4a2 2 0 0 0 0 4h3a2 2 0 0 1 0 4h-4M12 6v12"></path>
</svg>
</span>

<div >
<h3 id="protect-punctuality">{"Garantia de pontualidade"}</h3>

<p >{"Ganhe um cupom se o seu pedido chegar após a data de entrega estimada. Os termos se aplicam."}</p>

</div>

</section>

<section aria-labelledby="protect-refund" className={"customer-protections-module__vxuQzG__detail"}>
<span className={"customer-protections-module__vxuQzG__detailIcon"}><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 2h14l3 7H2l3-7ZM2 11h20v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-9Z" fill="currentColor" stroke="none"></path>
<path d="M12 2v7" strokeWidth="1.8" className={"source-inline-171"}></path>
<path d="M14.5 14h-3.7a1.6 1.6 0 0 0 0 3.2h2.4a1.6 1.6 0 0 1 0 3.2H9.5M12 12.5v9" strokeWidth="1.6" className={"source-inline-172"}></path>
</svg>
</span>

<div >
<h3 id="protect-refund">{"Reembolso se algo der errado"}</h3>

<p >{"Se o seu pedido for perdido ou danificado durante o transporte antes de chegar, reembolsamos automaticamente o seu dinheiro. Você não precisa fazer nada."}</p>

</div>

</section>

<section aria-labelledby="protect-delivery" className={"customer-protections-module__vxuQzG__detail"}>
<span className={"customer-protections-module__vxuQzG__detailIcon"}><svg width="22" height="22" viewBox="0 0 48 48" fill="currentColor" stroke="none" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9.73 7c-.78 0-1.48 0-2.06.05-.63.05-1.29.16-1.94.5a5 5 0 0 0-2.19 2.18 4.5 4.5 0 0 0-.4 1.27H27.2c.87 0 1.4 0 1.8.03a2.58 2.58 0 0 1 .45.08 1 1 0 0 1 .45.45l.02.06.05.37c.03.4.03.94.03 1.81V26a1 1 0 0 0 1 1h2a1 1 0 0 0 1-1v-8h4.03c1.23 0 1.36.03 1.44.05a1 1 0 0 1 .38.24c.06.06.14.16.69 1.26l.8 1.6a33.9 33.9 0 0 1 1.88 4.08 15 15 0 0 1 .64 2.7c.14 1 .14 2.04.14 4.5V36h-3.5a6.8 6.8 0 0 0-13 0h-8a6.8 6.8 0 0 0-12.48-1.24C7 34.4 7 33.91 7 33.2V32a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1v1.27c0 .78 0 1.48.05 2.06.05.63.16 1.29.5 1.94a5 5 0 0 0 2.87 2.46A6.8 6.8 0 0 0 19.5 40h8a6.8 6.8 0 0 0 13 0h3.95c.23 0 .52 0 .77-.02.29-.02.7-.08 1.14-.3a3 3 0 0 0 1.62-2.46c.02-.25.02-.54.02-.77v-4.19c0-2.24 0-3.57-.18-4.88a19 19 0 0 0-.81-3.43c-.42-1.25-1.02-2.44-2.02-4.45l-.87-1.74-.1-.19a7.7 7.7 0 0 0-1.38-2.14 5 5 0 0 0-1.86-1.16 7.7 7.7 0 0 0-2.54-.27H34v-.27c0-.78 0-1.48-.05-2.06a5.08 5.08 0 0 0-.5-1.94 5 5 0 0 0-2.18-2.19 5.07 5.07 0 0 0-1.94-.5C28.75 7 28.05 7 27.27 7H9.73Zm.1 31.37v-.74a3.2 3.2 0 1 1 0 .74ZM34 34.8a3.2 3.2 0 1 1 0 6.4 3.2 3.2 0 0 1 0-6.4Z"></path>
<path d="M1 19h16a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1H1a1 1 0 0 0-1 1v2a1 1 0 0 0 1 1ZM3 24a1 1 0 0 1 1-1h8a1 1 0 0 1 1 1v2a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-2Z"></path>
</svg>
</span>

<div >
<h3 id="protect-delivery">{"Se o seu pedido não for enviado no prazo"}</h3>

<p >{"Você não precisa fazer nada. Se ele não for despachado em até 7 dias úteis, cancelaremos o seu pedido e reembolsaremos automaticamente o seu dinheiro."}</p>

</div>

</section>

<div className={"customer-protections-module__vxuQzG__help"}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 14h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a9 9 0 0 1 18 0v7a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3"></path>
</svg>
<span >{"Precisa de ajuda? "}<Button type="button" data-close-sheet="" data-open-sheet="chat-sheet" variant={"source"} size={"source"}>{"Fale com nosso atendimento"}</Button>
{"."}</span>
</div>

<p className={"customer-protections-module__vxuQzG__terms"}>{"Consulte os "}<a href="#loja" data-close-sheet="">{"Termos e Condições"}</a>
{" para conhecer as condições de cada garantia."}</p>

</div>

</div>

</div>

<Button id="omo-chat-btn" type="button" data-open-sheet="chat-sheet" aria-label="Abrir atendimento" variant={"source"} size={"source"}><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8z"></path>
</svg>
</Button>

<div id="chat-sheet" role="dialog" aria-modal="true" aria-label="MixMor Atendimento" className={"sheet"} hidden={ctx.panel!=="chat"}>
<div className={"omo-chat"}>
<header >
<div ><strong >{"MixMor Atendimento"}</strong>
<small >{"● Online para tirar suas dúvidas"}</small>
</div>

<Button type="button" data-close-sheet="" aria-label="Fechar" variant={"source"} size={"source"}>{"×"}</Button>

</header>

<div id="omo-chat-log" className={"log"}><ChatLog /></div>

<div id="omo-chat-chips" className={"chips"}><ChatChips /></div>

<form id="omo-chat-form" onSubmit={ctx.onSubmit}>
<input id="omo-chat-input" placeholder="Digite sua dúvida..." autoComplete="off" maxLength={500} value={ctx.chatInput} onChange={(e)=>ctx.setChatInput(e.target.value)} />
<Button type="submit" variant={"source"} size={"source"}>{"Enviar"}</Button>

</form>

</div>

</div>

<div id="exit-coupon" hidden className={"sheet"}>
<div className={"sheet-card"}>
<div className={"sheet-head"}>
<span className={"bf-brand"}><span className={"bf-brand-seal"}>{"BF"}</span>
<span className={"bf-brand-name"}><b >{"BLACK"}</b>
<i >{"FRIDAY"}</i>
</span>
</span>

<Button type="button" data-close-sheet="" aria-label="Fechar" variant={"source"} size={"source"}>{"×"}</Button>

</div>

<p >{"Cupom da loja liberado para este pedido"}</p>

<h2 >{"Espere! Você tem R$ 7,00 de desconto para usar agora"}</h2>

<p >{"Seu kit continua disponível. Finalize hoje com o cupom aplicado no checkout."}</p>

<Button type="button" data-coupon="PIX7" className={"product-purchase-bar-module__IK5SXq__buyNow source-inline-173"} variant={"source"} size={"source"} disabled={false}><strong >{"Usar cupom de R$ 7,00"}</strong>
</Button>

</div>

</div>

<div id="lightbox" hidden className={"lightbox"}>
<Button type="button" data-close-sheet="" aria-label="Fechar" variant={"source"} size={"source"}>{"×"}</Button>

<img id="lightbox-img" alt="" />
</div>

<div id="kit-picker" className={"kit-picker"} hidden={ctx.panel!=="kit"}>
<div data-close-picker="" className={"kit-picker-backdrop"}></div>

<div role="dialog" aria-modal="true" aria-labelledby="kit-picker-title" className={"kit-picker-sheet"}>
<div className={"kit-picker-head"}>
<div >
<h2 id="kit-picker-title" tabIndex={-1}>{"Escolha a voltagem do climatizador"}</h2>

<p >{"Selecione uma variação disponível para continuar."}</p>

</div>

<Button type="button" data-close-picker="" aria-label="Fechar" variant={"source"} size={"source"}>{"×"}</Button>

</div>

<div className="kit-picker-grid">{KITS.map(variant=><Button key={variant.id} type="button" data-pick={variant.id} className={cn("kit-card",ctx.pick===variant.id&&"is-on")} variant="source" size="source" aria-pressed={ctx.pick===variant.id}><img src={variant.image} alt={variant.subtitle} width={160} height={160}/><span className="kit-card-name">{variant.subtitle}</span><strong>{catalogPrice(variant.price)}</strong>{variant.compare>variant.price&&<del>{money(variant.compare)}</del>}</Button>)}</div>

<Button type="button" id="kit-picker-go" data-confirm-kit="" className={"kit-picker-go"} variant={"source"} size={"source"} disabled={!ctx.pick}>{"Continuar"}</Button>

</div>

</div>

<div id="cart-drawer" className={"drawer-root"} hidden={ctx.panel!=="cart"}>
<div data-close-cart="" className={"drawer-backdrop"}></div>

<div className={"sheet-stack"}>
<aside role="dialog" aria-modal="true" aria-labelledby="cart-title" className={"drawer"}>
<div className={"sheet-top"}>
<span className={"sheet-shop"}><span className={"mx-storebrand"}><img src="/__l5e/assets-v1/46027456-70ea-4585-9f4a-85c84469229e/lojas--mixmor--logo.webp" alt="" /><span ><b >{"Mix Mor"}</b>
<small >{"Especial Black Friday"}</small>
</span>
</span>
</span>

<Button type="button" data-close-cart="" aria-label="Fechar" className={"sheet-x"} variant={"source"} size={"source"}>{"×"}</Button>

</div>

<div id="cart-body" className={"drawer-body"}><CartBody /></div>

<div id="cart-foot" className={"drawer-foot"}><CartFooter /></div>

</aside>

</div>

</div>

<div id="checkout" className={"checkout-root"} hidden={ctx.panel!=="checkout"}>
<div className={"ttc"}>
<header className={"ttc-head"}>
<div className={"ttc-brand"}>
<Button type="button" data-close-checkout="" aria-label="Voltar" className={"ttc-back"} variant={"source"} size={"source"}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M15 18 9 12l6-6"></path>
</svg>
</Button>

<img src={storeAvatar.url} alt="Logo Ventisol" className="ttc-store-avatar" />

<span className={"mx-storebrand on-orange"}><span ><span className="ttc-store-name-line"><b >{"Ventisol"}</b><img src="/__l5e/assets-v1/4239a4dc-2c09-4648-bfd8-4a8133e87e11/images--checkout--selo-verificado.png" alt="Verificado" width="20" height="20" className={"ttc-seal"} /></span>
<small >{"21.3K vendido(s)"}</small>
</span>
</span>
</div>

<div className={"ttc-secure"}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"></path>
<path d="m9 12 2 2 4-4"></path>
</svg>
<div ><div >{"PAGAMENTO"}</div>
<div >{"100% SEGURO"}</div>
</div>
</div>

</header>

<div id="checkout-form-view" className={"ttc-scroll"} hidden={ctx.step===3}>
<form id="checkout-form" noValidate hidden={false} onSubmit={ctx.onSubmit}>
<div data-ck-step="1" hidden={ctx.step!==1}>
<section aria-label="Etapas" className={"ttc-card pad"}><div className={"ttc-steps"}><div className={"ttc-step"}><i className={"line"}></i>
<div className={"ttc-dot on"}>{"1"}</div>
<span className={"on"}>{"Identificação"}</span>
</div>
<div className={"ttc-step"}><i className={"line"}></i>
<div className={"ttc-dot"}>{"2"}</div>
<span >{"Entrega"}</span>
</div>
<div className={"ttc-step"}><div className={"ttc-dot"}>{"3"}</div>
<span >{"Pagamento"}</span>
</div>
</div>
</section>

<div className={"ttc-orders"}><i ></i>
<b >{"1.479 pedidos"}</b>
<em >{"nas últimas 24h"}</em>
</div>

<section data-ck-cart="edit" className={"ttc-card"}><CheckoutSummary /></section>

<section className={"ttc-card"}>
<div className={"ttc-fields"}>
<label ><span >{"E-mail"}</span>

<input id="email" type="email" autoComplete="email" placeholder="email@email.com" className={"tt-input"} value={ctx.fields["email"]??""} onChange={ctx.onFieldChange} onBlur={ctx.onFieldBlur} />
<small data-error-for="email" className={"ttc-err"} hidden={!ctx.errors["email"]}>{ctx.errors["email"]}</small>

<div className={"ttc-note"}><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><rect width="20" height="16" x="2" y="4" rx="2"></rect>
<path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"></path>
</svg>
<span >{"Enviaremos seu código de rastreio para este e-mail. Confira a caixa de entrada e o spam."}</span>
</div>

</label>

<label ><span >{"Telefone"}</span>

<input id="phone" inputMode="tel" autoComplete="tel" placeholder="(11) 91234-5678" className={"tt-input"} value={ctx.fields["phone"]??""} onChange={ctx.onFieldChange} onBlur={ctx.onFieldBlur} />
<small data-error-for="phone" className={"ttc-err"} hidden={!ctx.errors["phone"]}>{ctx.errors["phone"]}</small>

<p className={"ttc-hint"}>{"Ao gerar o Pix, enviaremos um aviso por SMS. Se o pagamento continuar pendente, poderemos enviar um lembrete com o link."}</p>

</label>

<label ><span >{"Nome completo"}</span>

<input id="name" autoComplete="name" placeholder="Nome e Sobrenome" className={"tt-input"} value={ctx.fields["name"]??""} onChange={ctx.onFieldChange} onBlur={ctx.onFieldBlur} />
<small data-error-for="name" className={"ttc-err"} hidden={!ctx.errors["name"]}>{ctx.errors["name"]}</small>

</label>

<label ><span >{"CPF"}</span>

<input id="cpf" inputMode="numeric" autoComplete="off" placeholder="000.000.000-00" className={"tt-input"} value={ctx.fields["cpf"]??""} onChange={ctx.onFieldChange} onBlur={ctx.onFieldBlur} />
<small id="cpf-ok" className={"ttc-ok"} hidden={!validCpf(ctx.fields["cpf"]??"")}>{"CPF válido"}</small>

<small data-error-for="cpf" className={"ttc-err"} hidden={!ctx.errors["cpf"]}>{ctx.errors["cpf"]}</small>

</label>

<div className={"ttc-safe"}>
<p >{"Usamos seus dados de forma 100%"}<br  />{"segura para garantir a sua satisfação:"}</p>

<ul >
<li ><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"></path>
<path d="m9 12 2 2 4-4"></path>
</svg>
<span >{"Enviar o seu comprovante de compra e pagamento;"}</span>
</li>

<li ><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"></path>
<path d="m9 12 2 2 4-4"></path>
</svg>
<span >{"Ativar a sua garantia de devolução caso não fique satisfeito;"}</span>
</li>

<li ><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"></path>
<path d="m9 12 2 2 4-4"></path>
</svg>
<span >{"Acompanhar o andamento do seu pedido;"}</span>
</li>

</ul>

</div>

<Button type="button" data-ck-next="2" className={"tt-btn"} variant={"source"} size={"source"}>{"IR PARA A ENTREGA"}</Button>

</div>

</section>

<footer className={"ttc-foot"}>
<div >
<p >{"Formas de pagamento"}</p>

<img src="/__l5e/assets-v1/dfbfb703-26ca-4a40-bb6f-c15ffdcf64c5/images--checkout--pix-logo.webp" alt="Pix" />
</div>

<p className={"copy"}>{"© 2026 Ventisol"}</p>

<div className={"ttc-pill"}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"></path>
<path d="m9 12 2 2 4-4"></path>
</svg>
{" Ambiente seguro"}</div>

</footer>

</div>

<div data-ck-step="2" hidden={ctx.step!==2}>
<section data-ck-cart="edit" className={"ttc-card"}><CheckoutSummary /></section>

<section aria-label="Etapas" className={"ttc-card pad"}><div className={"ttc-steps"}><div className={"ttc-step"}><i className={"line done"}></i>
<div className={"ttc-dot on"}><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"></path>
</svg>
</div>
<span >{"Identificação"}</span>
</div>
<div className={"ttc-step"}><i className={"line"}></i>
<div className={"ttc-dot on"}>{"2"}</div>
<span className={"on"}>{"Entrega"}</span>
</div>
<div className={"ttc-step"}><div className={"ttc-dot"}>{"3"}</div>
<span >{"Pagamento"}</span>
</div>
</div>
</section>

<section className={"ttc-card"}>
<div className={"ttc-fields"}>
<div className={"ttc-ships"}>
<h4 ><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2"></path>
<path d="M15 18H9"></path>
<path d="M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.624l-3.48-4.35A1 1 0 0 0 17.52 8H14"></path>
<circle cx="17" cy="18" r="2"></circle>
<circle cx="7" cy="18" r="2"></circle>
</svg>
{" Escolha uma forma de entrega:"}</h4>

<div id="ck-ships"><ShippingOptions /></div>

</div>

<CheckoutPaymentMethods />

<label ><span >{"CEP"}</span>

<span className={"ttc-cep"}>
<input id="cep" inputMode="numeric" maxLength={9} autoComplete="postal-code" placeholder="00000-000" className={"tt-input"} value={ctx.fields["cep"]??""} onChange={ctx.onFieldChange} onBlur={ctx.onFieldBlur} />
<i id="cep-spin" hidden={!ctx.cep.isPending} className={"ttc-cep-spin"}></i>

</span>

<small id="cep-status" hidden={!ctx.cep.isPending} className={"ttc-hint"} aria-live="polite">{"Buscando endereço..."}</small>

<small data-error-for="cep" className={"ttc-err"} hidden={!ctx.errors["cep"]}>{ctx.errors["cep"]}</small>

</label>

<p className={"ttc-hint"}>{"Digite o CEP para carregar cidade, estado e endereço automaticamente. Informe número e complemento."}</p>

<div id="address-fields" hidden={digits(ctx.fields["cep"]??"").length!==8}>
<label ><span >{"Endereço"}</span>

<input id="street" autoComplete="address-line1" placeholder="Rua, Avenida..." className={"tt-input"} value={ctx.fields["street"]??""} onChange={ctx.onFieldChange} onBlur={ctx.onFieldBlur} />
<small data-error-for="street" className={"ttc-err"} hidden={!ctx.errors["street"]}>{ctx.errors["street"]}</small>

</label>

<div className={"ttc-grid"}>
<label ><span >{"Número"}</span>

<input id="number" placeholder="Nº" className={"tt-input"} value={ctx.fields["number"]??""} onChange={ctx.onFieldChange} onBlur={ctx.onFieldBlur} />
<small data-error-for="number" className={"ttc-err"} hidden={!ctx.errors["number"]}>{ctx.errors["number"]}</small>

</label>

<label ><span >{"Complemento"}</span>

<input id="complement" placeholder="Apartamento, bloco..." className={"tt-input"} value={ctx.fields["complement"]??""} onChange={ctx.onFieldChange} onBlur={ctx.onFieldBlur} />
<small data-error-for="complement" className={"ttc-err"} hidden={!ctx.errors["complement"]}>{ctx.errors["complement"]}</small>
</label>

</div>

<label ><span >{"Bairro"}</span>

<input id="neighborhood" placeholder="Bairro" className={"tt-input"} value={ctx.fields["neighborhood"]??""} onChange={ctx.onFieldChange} onBlur={ctx.onFieldBlur} />
<small data-error-for="neighborhood" className={"ttc-err"} hidden={!ctx.errors["neighborhood"]}>{ctx.errors["neighborhood"]}</small>

</label>

<div className={"ttc-grid uf"}>
<label ><span >{"Cidade"}</span>

<input id="city" className={"tt-input"} value={ctx.fields["city"]??""} onChange={ctx.onFieldChange} onBlur={ctx.onFieldBlur} />
<small data-error-for="city" className={"ttc-err"} hidden={!ctx.errors["city"]}>{ctx.errors["city"]}</small>

</label>

<label ><span >{"Estado (UF)"}</span>

<input id="state" maxLength={2} className={"tt-input"} value={ctx.fields["state"]??""} onChange={ctx.onFieldChange} onBlur={ctx.onFieldBlur} />
<small data-error-for="state" className={"ttc-err"} hidden={!ctx.errors["state"]}>{ctx.errors["state"]}</small>

</label>

</div>

</div>

<div className={"ttc-ship-note"}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"></path>
<path d="m9 12 2 2 4-4"></path>
</svg>
<div id="ck-ship-note">{SHIPPING.find(s=>s.id===ctx.shipping)?.days}</div>
</div>

<p id="form-error" className={"ttc-api"}>{ctx.formError}</p>

{ctx.pixBlocked&&<PixLimitNotice />}
{!ctx.pricingReady&&<p role="status" className="ttc-hint">Valores dos produtos a confirmar. O pagamento estará disponível após a configuração dos preços.</p>}
<Button id="pay-btn" type="submit" className={"tt-btn"} variant={"source"} size={"source"} disabled={ctx.payment.isPending||ctx.pixBlocked||!ctx.pricingReady}>{ctx.payment.isPending?"GERANDO PIX…":"IR PARA O PAGAMENTO"}</Button>

<Button type="button" data-ck-back="1" className={"ttc-ghost"} variant={"source"} size={"source"}>{"Voltar"}</Button>

</div>

</section>

<footer className={"ttc-foot"}>
<div >
<p >{"Formas de pagamento"}</p>

<img src="/__l5e/assets-v1/dfbfb703-26ca-4a40-bb6f-c15ffdcf64c5/images--checkout--pix-logo.webp" alt="Pix" />
</div>

<p className={"copy"}>{"© 2026 Ventisol"}</p>

<div className={"ttc-pill"}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"></path>
<path d="m9 12 2 2 4-4"></path>
</svg>
{" Ambiente seguro"}</div>

</footer>

</div>

</form>

</div>

{ctx.step===3&&ctx.charge&&<PixPayment charge={ctx.charge} summary={<CheckoutSummary receiptOnly />} onBack={ctx.backFromPayment} onPaid={ctx.goToOrderPage} />}
<div id="pix-view" className={"ttc-scroll"} hidden={true}>
<section data-ck-cart="pay" className={"ttc-card"}><CheckoutSummary /></section>

<section aria-label="Etapas" className={"ttc-card pad"}><div className={"ttc-steps"}><div className={"ttc-step"}><i className={"line done"}></i>
<div className={"ttc-dot on"}><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"></path>
</svg>
</div>
<span >{"Identificação"}</span>
</div>
<div className={"ttc-step"}><i className={"line done"}></i>
<div className={"ttc-dot on"}><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"></path>
</svg>
</div>
<span >{"Entrega"}</span>
</div>
<div className={"ttc-step"}><div className={"ttc-dot on"}>{"3"}</div>
<span className={"on"}>{"Pagamento"}</span>
</div>
</div>
</section>

<section className={"ttc-card ttc-pay"}>
<div className={"ttc-pixhead"}>
<img src="/__l5e/assets-v1/dfbfb703-26ca-4a40-bb6f-c15ffdcf64c5/images--checkout--pix-logo.webp" alt="Pix" />
<div >
<strong >{"Pagamento via Pix"}</strong>

<p >{"Aprovação imediata • "}<b id="lv-pix-total-inline"></b>
</p>

</div>

</div>

<div className={"ttc-brands"}>
<span className={"bf-brand"}><span className={"bf-brand-seal"}>{"BF"}</span>
<span className={"bf-brand-name"}><b >{"BLACK"}</b>
<i >{"FRIDAY"}</i>
</span>
</span>

<i ></i>

<img src="/__l5e/assets-v1/97d98a10-fe6c-40ab-8429-48ed31b56564/images--checkout--receita-federal.png" alt="Receita Federal" className={"rf"} />
</div>

<div className={"ttc-pixbox"}>
<div className={"ttc-status"}>
<span className={"ttc-wait"}><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="12" cy="12" r="10"></circle>
<polyline points="12 6 12 12 16 14"></polyline>
</svg>
<span id="lv-pix-status-text">{"Aguardando pagamento · verificação a cada 1 segundo"}</span>
</span>

<span id="lv-pix-timer" role="timer">{"10:00"}</span>

</div>

<div className={"ttc-qr"}>
<div id="lv-pix-loading" className={"ttc-loading"}><div className={"ttc-spin"}></div>
<strong >{"Gerando QR Code PIX…"}</strong>
<small >{"Aguarde alguns segundos"}</small>
</div>

<img id="lv-pix-qr" alt="QR Code PIX" hidden />
</div>

<p className={"ttc-pixcopy"}>{"Abra o app do seu banco, escaneie o QR Code ou use o "}<strong >{"Pix Copia e Cola"}</strong>
{"."}</p>

<div className={"ttc-amount"}>
<div ><small >{"VALOR TOTAL"}</small>
<strong id="lv-pix-total-big"></strong>
</div>

<div className={"ttc-approve"}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"></path>
<path d="m9 12 2 2 4-4"></path>
</svg>
<span >{"Aprovação imediata"}</span>
</div>

</div>

<div id="lv-pix-code" className={"ttc-code"}>{"Gerando código PIX..."}</div>

<Button id="lv-copy-pix" type="button" className={"ttc-copy"} variant={"source"} size={"source"}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><rect width="14" height="14" x="8" y="8" rx="2"></rect>
<path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"></path>
</svg>
<span >{"COPIAR CÓDIGO PIX"}</span>
</Button>

<Button id="lv-already-paid" type="button" className={"ttc-ghost"} variant={"source"} size={"source"}>{"JÁ PAGUEI — ABRIR PRÓXIMA ETAPA"}</Button>

</div>

<div className={"ttc-crypto"}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"></path>
<path d="m9 12 2 2 4-4"></path>
</svg>
<span >{"Pagamento processado com criptografia de ponta a ponta"}</span>
</div>

<Button id="lv-back-3" type="button" data-ck-back="2" className={"ttc-ghost"} variant={"source"} size={"source"}>{"Voltar"}</Button>

</section>

<footer className={"ttc-foot"}>
<div >
<p >{"Formas de pagamento"}</p>

<img src="/__l5e/assets-v1/dfbfb703-26ca-4a40-bb6f-c15ffdcf64c5/images--checkout--pix-logo.webp" alt="Pix" />
</div>

<p className={"copy"}>{"© 2026 Ventisol"}</p>

<div className={"ttc-pill"}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"></path>
<path d="m9 12 2 2 4-4"></path>
</svg>
{" Ambiente seguro"}</div>

</footer>

</div>

</div>

</div>





</>
);}
