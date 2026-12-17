import { useLayoutEffect, useRef, useState } from 'react';
import {
  BadgeCheck,
  Bike,
  Check,
  ChefHat,
  House,
  Pause,
  Play,
  RotateCcw,
  ShoppingBag,
  Smartphone,
  Store,
} from 'lucide-react';
import { RESTAURANT_TRIAL_PATH } from '../../marketingPaths';
import { demoStores } from '../storefrontDemo/catalog';
import { mountOrderStory } from './motion';
import './OrderStory.css';
import './responsive.css';

const money = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const basePrice = demoStores['braseiro-burger'].products.find(
  (product) => product.id === 'brasa-bacon',
)!.price;
const baconPrice = 400;

// This is an isolated illustration. It never creates a cart, charge or order.
export function OrderStory() {
  const root = useRef<HTMLElement>(null);
  const [extra, setExtra] = useState(false);
  const [withoutOnion, setWithoutOnion] = useState(false);
  const total = money.format((basePrice + (extra ? baconPrice : 0)) / 100);
  useLayoutEffect(() => {
    const element = root.current;
    if (element) return mountOrderStory(element);
  }, []);
  return (
    <section
      ref={root}
      className="gx-order-story"
      aria-label="Demonstração de um pedido do cardápio à entrega"
    >
      <a className="gxos-skip" href="#vitrines">Pular animação</a>
      <div className="gxos-stage gx-campaign-cover">
        <div className="gxos-glow"></div>
        <div className="gxos-wipe"></div>
        <div className="gxos-orbit"></div>
        <div className="gxos-wrap gxos-scene">
          <div className="gxos-copy gxos-hero">
            <h1 id="gx-campaign-title">
              Do pedido
              <br /> <span>à entrega.</span>
            </h1>
            <p>Gerencie o cardápio, os pedidos e os pagamentos do seu restaurante em um só lugar.</p>
            <div className="gxos-actions">
              <a className="gxos-pill gxos-primary" href={RESTAURANT_TRIAL_PATH}>
                Solicitar teste grátis
              </a>
              <button type="button" className="gxos-watch" data-gx-demo="" id="gx-order-start">
                <span>
                  <Play className="gxos-ico" aria-hidden="true" />
                </span>
                Ver em ação
              </button>
            </div>
          </div>
          <div className="gxos-copy gxos-text1">
            <div className="gxos-eyebrow">
              <Smartphone className="gxos-ico" aria-hidden="true" />
              Cardápio digital
            </div>
            <h2>
              Do jeito
              <br /> <span>do cliente.</span>
            </h2>
            <p>
              O cliente abre o cardápio por link ou QR Code. Escolha os adicionais e faça um pedido de teste.
            </p>
            <small>Simulação sem cobrança.</small>
          </div>
          <div className="gxos-copy gxos-text2">
            <div className="gxos-eyebrow">
              <ChefHat className="gxos-ico" aria-hidden="true" />
              Painel da cozinha
            </div>
            <h2>
              Direto para
              <br /> <span>a cozinha.</span>
            </h2>
            <p>
              A cozinha recebe a comanda com os adicionais e avisa o entregador quando o pedido fica pronto.
            </p>
            <button type="button" className="gxos-pill gxos-primary" data-to="3">
              Marcar como pronto
            </button>
          </div>
          <div className="gxos-copy gxos-text3">
            <div className="gxos-eyebrow">
              <Bike className="gxos-ico" aria-hidden="true" />
              Delivery
            </div>
            <h2>
              Saiu para
              <br /> <span>entrega.</span>
            </h2>
            <p>
              O entregador consulta o endereço e a rota pelo celular. O cliente acompanha cada mudança de
              status do pedido.
            </p>
            <button type="button" className="gxos-watch" data-to="0">
              <span>
                <RotateCcw className="gxos-ico" aria-hidden="true" />
              </span>
              Rever a jornada
            </button>
          </div>
          <div className="gxos-food" aria-hidden="true">
            <div className="gxos-shadow"></div>
            <div className="gxos-garnish"></div>
            <div className="gxos-stack"></div>
            <div className="gxos-toast gxos-order">
              <b>
                <ShoppingBag className="gxos-ico" aria-hidden="true" />
              </b>
              <div>
                <strong>Novo pedido</strong>
                <small>#601 · Delivery</small>
              </div>
            </div>
            <div className="gxos-toast gxos-pix">
              <b>
                <BadgeCheck className="gxos-ico" aria-hidden="true" />
              </b>
              <div>
                <strong>Pix aprovado</strong>
                <small className="gxos-price">{total}</small>
              </div>
              <span>
                <Check className="gxos-ico" aria-hidden="true" />
              </span>
            </div>
          </div>
          <div className="gxos-device">
            <div className="gxos-screen">
              <div className="gxos-statusbar">
                9:41 <u></u>
                <svg width="46" height="12" viewBox="0 0 46 12" fill="currentColor">
                  <path d="M1 10V8h2v2zm3 0V6h2v4zm3 0V4h2v6zm3 0V2h2v8zM16 4a8 8 0 0 1 12 0l-1 1a6.6 6.6 0 0 0-10 0zm2 2a5.5 5.5 0 0 1 8 0l-1 1a4 4 0 0 0-6 0zm2 2a2.7 2.7 0 0 1 4 0l-2 2.4z" />
                  <rect x="31" y="3" width="13" height="7" rx="2" />
                </svg>
              </div>
              <div className="gxos-store">
                <Store className="gxos-ico" aria-hidden="true" /> Braseiro Burger
              </div>
              <div className="gxos-product" role="img" aria-label="Hambúrguer Brasa Bacon"></div>
              <div className="gxos-checkout">
                <h3>Brasa Bacon</h3>
                <p>Pão brioche, carne, cheddar, bacon, cebola roxa, alface e tomate.</p>
                <div className="gxos-options">
                  <label>
                    <input type="checkbox" checked={extra} onChange={(e) => setExtra(e.target.checked)} />
                    Bacon extra <span>+ {money.format(baconPrice / 100)}</span>
                  </label>
                  <label>
                    <input
                      type="checkbox"
                      checked={withoutOnion}
                      onChange={(e) => setWithoutOnion(e.target.checked)}
                    />
                    Sem cebola
                  </label>
                </div>
                <button type="button" className="gxos-pill gxos-primary" data-to="2">
                  Fazer pedido{' '}
                  <span className="gxos-price" aria-live="polite">
                    {total}
                  </span>
                </button>
              </div>
            </div>
          </div>
          <div className="gxos-printer" aria-label="Comanda simulada" role="group">
            <div className="gxos-slot">
              <span></span>
            </div>
            <div className="gxos-paper-mask">
              <div className="gxos-paper">
                <div className="gxos-bill-head">
                  <svg width="43" viewBox="0 0 600 470" className="gxos-logo">
                    <use href="#gx-official" />
                  </svg>{' '}
                  Braseiro Burger
                </div>
                <div className="gxos-row">
                  <strong>Pedido #601</strong>
                  <b>Delivery</b>
                </div>
                <div className="gxos-line"></div>
                <div className="gxos-row">
                  <strong>1× Brasa Bacon</strong>
                  <span>{money.format(basePrice / 100)}</span>
                </div>
                <div className="gxos-notes">
                  <div hidden={!extra}>
                    + Bacon extra <span>{money.format(baconPrice / 100)}</span>
                  </div>
                  <div hidden={!withoutOnion}>Sem cebola</div>
                  {!extra && !withoutOnion && <div>Preparo padrão</div>}
                </div>
                <div className="gxos-line"></div>
                <div className="gxos-row">
                  <strong>Total</strong>
                  <strong className="gxos-price">{total}</strong>
                </div>
                <div className="gxos-paid">
                  <Check className="gxos-ico" aria-hidden="true" /> Pago com Pix
                </div>
                <div className="gxos-barcode"></div>
              </div>
            </div>
          </div>
          <div className="gxos-map">
            <div className="gxos-map-inside" aria-hidden="true">
              <svg
                className="gxos-grid"
                viewBox="0 0 500 490"
                xmlns="http://www.w3.org/2000/svg"
                fill="none"
                strokeLinejoin="round"
              >
                <defs>
                  <pattern id="gx-order-blocks" width="125" height="105" patternUnits="userSpaceOnUse">
                    <rect width="125" height="105" fill="#fdfbf4" />
                    <g fill="#efeade">
                      <rect x="5" y="5" width="115" height="46" rx="5" />
                      <rect x="5" y="60" width="49" height="40" rx="4" />
                      <rect x="63" y="60" width="57" height="40" rx="4" />
                    </g>
                  </pattern>
                </defs>
                <rect x="-150" y="-150" width="800" height="800" fill="url(#gx-order-blocks)" />
                <path
                  fill="#cfe9bb"
                  d="M8 110h110v95H8zM381 321h111v151H381zM132 375h46v42h-46zM255 5h115v45H255z"
                />
                <path
                  stroke="#b8e2ed"
                  strokeWidth="43"
                  d="M-50 0C30 200 145 158 203 232S236 392 270 447 430 458 380 590"
                />
                <path
                  stroke="#fff"
                  strokeWidth="17"
                  d="M-50 105H550M0 317H520M125 -20V540M-50 0 500 520M250 -30V510M0 420H550"
                />
                <path stroke="#fff" strokeWidth="16" d="M125 370V318H250V210H375V105" />
                <path
                  stroke="#f1b89b"
                  strokeWidth="6"
                  strokeDasharray="4 8"
                  d="M125 370V318H250V210H375V105"
                />
                <path
                  id="gx-order-route"
                  pathLength="1"
                  stroke="#fa530d"
                  strokeLinecap="round"
                  strokeWidth="7"
                  d="M125 370V328Q125 318 135 318H240Q250 318 250 308V220Q250 210 260 210H365Q375 210 375 200V105"
                />
              </svg>
              <div className="gxos-pin gxos-origin">
                <Store className="gxos-ico" aria-hidden="true" />
              </div>
              <div className="gxos-pin gxos-goal">
                <House className="gxos-ico" aria-hidden="true" />
              </div>
              <div className="gxos-rider gxos-pin">
                <Bike className="gxos-ico" aria-hidden="true" />
              </div>
            </div>
            <div className="gxos-toast gxos-delivered">
              <b>
                <Check className="gxos-ico" aria-hidden="true" />
              </b>
              <div>
                <strong>Pedido entregue</strong>
                <small>#601 · Brasa Bacon</small>
              </div>
            </div>
          </div>
        </div>
        <button type="button" className="gxos-hint" data-to="1">
          <span className="gxos-mouse"></span>Role para explorar
        </button>
        <div className="gxos-transport">
          <button type="button" id="gx-order-playback" aria-label="Reproduzir animação">
            <Play className="gxos-ico" aria-hidden="true" />
            <Pause className="gxos-ico" aria-hidden="true" />
          </button>
          <div className="gxos-stops">
            <button type="button" data-to="1">
              Cardápio
            </button>
            <button type="button" data-to="2">
              Cozinha
            </button>
            <button type="button" data-to="3">
              Entrega
            </button>
            <span></span>
          </div>
        </div>
      </div>
    </section>
  );
}
