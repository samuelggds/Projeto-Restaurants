import { useEffect, useState, useMemo } from 'react';
import { Check, Clock3, Gift } from 'lucide-react';
import api from '../../../Services/api';
import { RESTAURANT_TRIAL_PATH } from '../marketingPaths';
import { trialDuration } from '../trialDuration';
import { presentPlanBenefits } from './planBenefitPresentation';

type PlanCode = 'BASICO' | 'PREMIUM' | 'GESTAO_TOTAL';
type PublicPlan = { code: PlanCode; name: string; description: string; monthlyFee: number; trialDays: number; features: string[]; featured: boolean };
const order: Record<PlanCode, number> = {BASICO:1,PREMIUM:2,GESTAO_TOTAL:3};
function validCatalog(data: unknown): PublicPlan[] {
  const input = Array.isArray((data as {plans?: unknown[]})?.plans) ? (data as {plans:unknown[]}).plans : [];
  const parsed: PublicPlan[] = [];
  for(const item of input){
    if(!item || typeof item !== 'object') continue;
    const p = item as Record<string,unknown>;
    const code=String(p.code??'').toUpperCase();
    if(code!=='BASICO' && code!=='PREMIUM' && code!=='GESTAO_TOTAL') continue;
    const features = Array.isArray(p.features) ? p.features.map(x=>String(x)) : [];
    const amount=Number(p.monthlyFee);
    const trialDays = Number(p.trialDays);
    if (!Number.isFinite(amount) || amount <= 0 || !Number.isInteger(trialDays) || trialDays <= 0) continue;
    parsed.push({code,name:String(p.name??code),description:String(p.description??''),monthlyFee:amount,trialDays,featured:Boolean(p.featured),features});
  }
  return parsed;
}
const currency=(n:number)=>new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(n);
export function ApprovedMarketingPlans(){
 const [plans,setPlans]=useState<PublicPlan[] | null>(null);
 useEffect(()=>{let active=true;api.get('/platform/plans',{skipBaseUrlFallback:true}).then(r=>{if(active)setPlans(validCatalog(r.data))}).catch(()=>{if(active)setPlans([])});return()=>{active=false}},[]);
 const sorted=useMemo(()=>(plans ?? []).filter((plan) => plan.code !== 'GESTAO_TOTAL').sort((a,b)=>order[a.code]-order[b.code]),[plans]);
 if (!plans) return <p role="status">Carregando planos…</p>;
 if (!sorted.length) return <p>Os planos estão indisponíveis no momento. <a href="#contato">Falar com a equipe</a></p>;
 return (
   <div className="price-grid" aria-label="Planos da GastroNexa">
     {sorted.map(plan => {
       const details = presentPlanBenefits(plan.features);
       const advanced = plan.code === 'PREMIUM';
       const title = plan.name;
       const sections = [...details.sections];
       if (advanced) {
         const priority = (category: string) => Number(category === 'management' || category === 'support');
         sections.sort((a, b) => priority(b.category) - priority(a.category));
       }
       const features = sections.flatMap(section => section.items);
       const visible = features.slice(0, 4);
       const remaining = features.slice(4);
       const hasConditions = remaining.length + details.bonuses.length + details.upcoming.length > 0;

       return (
         <article className={advanced ? 'price-card featured' : 'price-card'} key={plan.code}>
           <div className="plan-heading">
             <h3>{title}</h3>
           </div>
           <div className="price"><strong>{currency(plan.monthlyFee)}</strong><span>/mês</span></div>
           <p className="plan-desc">{trialDuration(plan.trialDays)} de teste grátis, sem cartão.</p>
           <p className="plan-desc">{plan.description}</p>
           <ul className="plan-features">
             {visible.map(benefit => (
               <li key={benefit.original}>
                 <Check size={16} aria-hidden="true" />
                 <span>{benefit.title}{benefit.detail && <small>{benefit.detail}</small>}</span>
               </li>
             ))}
           </ul>
           {hasConditions && (
             <details>
               <summary>Ver todos os benefícios e condições</summary>
               <ul className="plan-features">
                 {remaining.map(benefit => (
                   <li key={benefit.original}>
                     <Check size={16} aria-hidden="true" />
                     <span>{benefit.title}{benefit.detail && <small>{benefit.detail}</small>}</span>
                   </li>
                 ))}
                 {details.bonuses.map(benefit => (
                   <li key={benefit.original}>
                     <Gift size={16} aria-hidden="true" />
                     <span>{benefit.title}{benefit.detail && <small>{benefit.detail}</small>}</span>
                   </li>
                 ))}
                 {details.upcoming.map(benefit => (
                   <li key={benefit.original}>
                     <Clock3 size={16} aria-hidden="true" /><span>{benefit.title} (em breve)</span>
                   </li>
                 ))}
               </ul>
             </details>
           )}
           <a className={advanced ? 'main-btn' : 'outline-btn'} href={`${RESTAURANT_TRIAL_PATH}?plano=${plan.code}`}>
             Testar o plano {title}
           </a>
         </article>
       );
     })}
   </div>
 );
}
