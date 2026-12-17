import type { ReactNode } from 'react';
import { MessageCircle } from 'lucide-react';
import { RESTAURANT_TRIAL_PATH } from '../marketingPaths';
import { OrderStory } from './orderStory/OrderStory';
import './RestaurantCampaignHero.css';

const images = '/marketing-vitrines';
const commercialWhatsApp =
  'https://wa.me/5585998341876?text=Ol%C3%A1%21%20Quero%20contratar%20a%20GastroNexa%20para%20meu%20restaurante.';

export function RestaurantCampaignHero({
  showcase,
  children,
}: {
  showcase?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <section id="inicio" className="gx-campaign-intro" aria-labelledby="gx-campaign-title">
      <OrderStory />
      <div className="gx-campaign-tracking">
        <a href={RESTAURANT_TRIAL_PATH + '?acompanhar=1'}>Acompanhar solicitação</a>
      </div>
      {showcase}
      {children && (
        <section className="gx-campaign-contact" id="contato" aria-labelledby="gx-contact-heading">
          <div className="gx-campaign-contact-layout">
            <div className="gx-campaign-contact-story">
              <img
                src={`${images}/atendimento-balcao.webp`}
                alt=""
                loading="lazy"
                width="760"
                height="930"
              />
              <div>
                <h2 id="gx-contact-heading">Como você<br /><em>atende hoje?</em></h2>
                <p>Conte um pouco sobre a sua operação. Nossa equipe ajuda você a escolher o plano e a colocar o cardápio no ar.</p>
                <div className="gx-campaign-contact-links">
                  <a href="#planos">Comparar os planos</a>
                  <a href={commercialWhatsApp} target="_blank" rel="noopener noreferrer">
                    <MessageCircle size={18} aria-hidden="true" /> Falar no WhatsApp
                  </a>
                </div>
              </div>
            </div>
            <div className="gx-campaign-contact-form">{children}</div>
          </div>
        </section>
      )}
    </section>
  );
}

