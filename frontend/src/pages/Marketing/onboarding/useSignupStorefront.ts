import { useEffect, useMemo, useRef, useState } from 'react';
import type { RestaurantCategory } from '../../../config/restaurantCategory';
import { createPersistentImageDataUrl } from '../../../utils/persistentImage';
import { getSignupStorefront } from './signupStorefrontDefaults';
import { uploadTrialProductPhoto, type TrialStorefront } from './trialApi';

type BannerDraft = {
  id: number;
  templateIndex?: number;
  title?: string;
  description?: string;
  highlight?: string;
};
export type StorefrontPhotoSlot = 'cover' | 'logo' | `banner-${number}`;
export const MAX_SIGNUP_BANNERS = 8;

export function useSignupStorefront(category: RestaurantCategory | '', name: string) {
  const defaults = useMemo(() => getSignupStorefront(category, name), [category, name]);
  const [photos, setPhotos] = useState<Partial<Record<StorefrontPhotoSlot, string>>>({});
  const [customBanners, setCustomBanners] = useState<BannerDraft[] | null>(null);
  const nextId = useRef(1);
  const draftBanners: BannerDraft[] =
    customBanners ??
    defaults.banners.map((_, i) => ({
      id: -(i + 1),
      templateIndex: i,
    }));
  const cover = photos.cover || defaults.cover;
  const logo = photos.logo || defaults.logo;
  const banners = draftBanners.map((draft) => {
    const template =
      draft.templateIndex === undefined ? undefined : defaults.banners[draft.templateIndex];
    return {
      id: draft.id,
      templateIndex: template ? draft.templateIndex : undefined,
      title: draft.title ?? template?.title ?? '',
      highlight: draft.highlight ?? template?.highlight ?? '',
      description: draft.description ?? template?.description ?? '',
      image: photos[`banner-${draft.id}`] || template?.image || cover,
    };
  });
  const [photoError, setPhotoError] = useState('');
  const [reading, setReading] = useState(false);
  const reads = useRef(new Map<StorefrontPhotoSlot, symbol>());
  const uploads = useRef<{
    token: string;
    ids: Map<string, string>;
    controller: AbortController;
  } | null>(null);
  useEffect(() => {
    const activeReads = reads.current;
    return () => {
      activeReads.clear();
      uploads.current?.controller.abort();
    };
  }, []);

  function removePhoto(slot: StorefrontPhotoSlot) {
    reads.current.delete(slot);
    setReading(reads.current.size > 0);
    setPhotoError('');
    setPhotos((previous) => {
      const next = { ...previous };
      delete next[slot];
      return next;
    });
  }

  async function choosePhoto(slot: StorefrontPhotoSlot, file: File) {
    const request = Symbol();
    reads.current.set(slot, request);
    setReading(true);
    setPhotoError('');
    try {
      const source = await createPersistentImageDataUrl(file, slot === 'logo' ? 640 : 1600);
      if (reads.current.get(slot) === request) {
        setPhotos((previous) => ({ ...previous, [slot]: source }));
      }
    } catch (error) {
      if (reads.current.get(slot) === request) {
        setPhotoError(
          error instanceof Error ? error.message : 'Não foi possível ler a imagem escolhida.',
        );
      }
    } finally {
      if (reads.current.get(slot) === request) {
        reads.current.delete(slot);
        setReading(reads.current.size > 0);
      }
    }
  }

  function editBanner(
    id: number,
    changes: Partial<Pick<BannerDraft, 'title' | 'highlight' | 'description'>>,
  ) {
    setCustomBanners((previous) =>
      (previous ?? draftBanners).map((b) => (b.id === id ? { ...b, ...changes } : b)),
    );
  }

  function addBanner() {
    const id = nextId.current++;
    setCustomBanners((previous) => {
      const current = previous ?? draftBanners;
      return current.length >= MAX_SIGNUP_BANNERS
        ? current
        : [...current, { id, title: 'Nova promoção' }];
    });
    return id;
  }

  function removeBanner(id: number) {
    removePhoto(`banner-${id}`);
    setCustomBanners((previous) => (previous ?? draftBanners).filter((b) => b.id !== id));
  }

  function restoreBanners() {
    draftBanners.forEach((b) => removePhoto(`banner-${b.id}`));
    setCustomBanners(null);
  }

  function clearUploads() {
    uploads.current?.controller.abort();
    uploads.current = null;
  }

  const customBannerPhotos = draftBanners.some((b) => Boolean(photos[`banner-${b.id}`]));
  const changed = Boolean(
    photos.cover || photos.logo || customBanners !== null || customBannerPhotos,
  );
  async function reviewedStorefront(token: string): Promise<TrialStorefront | undefined> {
    if (reads.current.size) throw new Error('Aguarde a leitura das fotos para continuar.');
    if (!changed) return;
    if (banners.some((b) => !b.title.trim()))
      throw new Error('Preencha o título de cada banner antes de continuar.');
    if (uploads.current?.token !== token || uploads.current.controller.signal.aborted) {
      clearUploads();
      uploads.current = { token, ids: new Map(), controller: new AbortController() };
    }
    const session = uploads.current;
    async function savePhoto(source: string) {
      const cached = session.ids.get(source);
      if (cached) return cached;
      const { imageId } = await uploadTrialProductPhoto(token, source, session.controller.signal);
      session.ids.set(source, imageId);
      return imageId;
    }
    const result: TrialStorefront = {};
    if (photos.cover) result.coverImageId = await savePhoto(photos.cover);
    if (photos.logo) result.logoImageId = await savePhoto(photos.logo);
    if (customBanners !== null || customBannerPhotos) {
      const reviewed: NonNullable<TrialStorefront['banners']> = [];
      for (const banner of banners) {
        const customPhoto = photos[`banner-${banner.id}`];
        reviewed.push({
          title: banner.title.trim(),
          ...(banner.highlight.trim() ? { highlight: banner.highlight.trim() } : {}),
          ...(banner.description.trim() ? { description: banner.description.trim() } : {}),
          ...(banner.templateIndex === undefined ? {} : { templateIndex: banner.templateIndex }),
          ...(customPhoto ? { imageId: await savePhoto(customPhoto) } : {}),
        });
      }
      result.banners = reviewed;
    }
    return result;
  }
  return {
    defaults,
    cover,
    logo,
    banners,
    photos,
    changed,
    customBanners: customBanners !== null || customBannerPhotos,
    reading,
    photoError,
    choosePhoto,
    removePhoto,
    editBanner,
    addBanner,
    removeBanner,
    restoreBanners,
    clearUploads,
    reviewedStorefront,
  };
}

export type SignupStorefrontDraft = ReturnType<typeof useSignupStorefront>;
