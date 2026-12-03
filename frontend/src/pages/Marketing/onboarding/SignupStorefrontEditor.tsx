import { useState } from 'react';
import { Camera, ImagePlus, Plus, Trash2 } from 'lucide-react';
import {
  MAX_SIGNUP_BANNERS,
  type SignupStorefrontDraft,
  type StorefrontPhotoSlot,
} from './useSignupStorefront';

type Props = { storefront: SignupStorefrontDraft };

function PhotoControl({
  storefront,
  slot,
  label,
  image,
}: Props & {
  slot: StorefrontPhotoSlot;
  label: string;
  image: string;
}) {
  return (
    <div className="gx-storefront-editor__photo">
      <img src={image} alt="" width={60} height={48} />
      <label className="gx-storefront-editor__picker">
        <span>{label}</span>
        <span className="gx-storefront-editor__file-action" aria-hidden="true">
          <ImagePlus size={16} />
          {storefront.photos[slot] ? 'Trocar foto' : 'Escolher foto'}
        </span>
        <input
          type="file"
          accept="image/jpeg,image/png,image/webp"
          name={`storefront-${slot}`}
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = '';
            if (file) void storefront.choosePhoto(slot, file);
          }}
        />
      </label>
      {storefront.photos[slot] && (
        <button
          type="button"
          onClick={() => storefront.removePhoto(slot)}
          aria-label={`Restaurar imagem padrão: ${label}`}
        >
          Restaurar padrão
        </button>
      )}
    </div>
  );
}

export function SignupStorefrontEditor({ storefront }: Props) {
  const [selected, setSelected] = useState<number>();
  const banner = storefront.banners.find((b) => b.id === selected) ?? storefront.banners[0];
  return (
    <div className="gx-storefront-editor">
      <details>
        <summary>
          <Camera size={19} aria-hidden />
          Capa e foto de perfil
        </summary>
        <div className="gx-storefront-editor__content">
          <p>Escolha suas imagens ou use as sugeridas para o seu restaurante.</p>
          <PhotoControl
            storefront={storefront}
            slot="cover"
            label="Foto da capa"
            image={storefront.cover}
          />
          <PhotoControl
            storefront={storefront}
            slot="logo"
            label="Foto do perfil"
            image={storefront.logo}
          />
          <small>JPG, PNG ou WebP, até 5 MB por foto.</small>
        </div>
      </details>
      <details>
        <summary>
          <ImagePlus size={19} aria-hidden />
          Banners do cardápio <span>{storefront.banners.length}</span>
        </summary>
        <div className="gx-storefront-editor__content">
          {banner && (
            <>
              <label>
                Banner em edição
                <select
                  value={banner.id}
                  onChange={(event) => setSelected(Number(event.currentTarget.value))}
                >
                  {storefront.banners.map((item, index) => (
                    <option key={item.id} value={item.id}>
                      {index + 1}. {item.title || 'Sem título'}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Título do banner
                <input
                  name="storefrontBannerTitle"
                  value={banner.title}
                  maxLength={80}
                  onChange={(event) =>
                    storefront.editBanner(banner.id, { title: event.currentTarget.value })
                  }
                />
              </label>
              <label>
                Texto em destaque
                <input
                  name="storefrontBannerHighlight"
                  value={banner.highlight}
                  maxLength={50}
                  onChange={(event) =>
                    storefront.editBanner(banner.id, { highlight: event.currentTarget.value })
                  }
                />
              </label>
              <label>
                Descrição do banner
                <input
                  name="storefrontBannerDescription"
                  value={banner.description}
                  maxLength={180}
                  onChange={(event) =>
                    storefront.editBanner(banner.id, { description: event.currentTarget.value })
                  }
                />
              </label>
              <PhotoControl
                storefront={storefront}
                slot={`banner-${banner.id}`}
                label="Foto do banner"
                image={banner.image}
              />
            </>
          )}
          <div className="gx-storefront-editor__actions">
            {storefront.banners.length < MAX_SIGNUP_BANNERS && (
              <button type="button" onClick={() => setSelected(storefront.addBanner())}>
                <Plus size={16} aria-hidden />
                Adicionar banner
              </button>
            )}
            {banner && (
              <button type="button" onClick={() => storefront.removeBanner(banner.id)}>
                <Trash2 size={16} aria-hidden />
                Remover banner
              </button>
            )}
            {storefront.customBanners && (
              <button type="button" onClick={storefront.restoreBanners}>
                Restaurar banners do modelo
              </button>
            )}
          </div>
        </div>
      </details>
      {storefront.reading && <p role="status">Lendo foto…</p>}
      {storefront.photoError && <p role="alert">{storefront.photoError}</p>}
    </div>
  );
}
