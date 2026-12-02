import { useEffect, useRef, useState } from 'react';
import { isAxiosError } from 'axios';
import {
  createMenuReadingImage,
  createPersistentImageDataUrl,
} from '../../../utils/persistentImage';
import {
  generateTrialProductPhoto,
  readTrialMenuPhoto,
  trialRequestError,
  uploadTrialProductPhoto,
  type TrialMenuItem,
  type TrialMenuProduct,
  type TrialMenuSession,
} from './trialApi';

type PhotoMode = 'menu' | 'product';
type MenuFile = {
  id: string;
  file: File;
  mode: PhotoMode;
  processed: boolean;
  result?: string;
  error?: string;
  fingerprint?: string;
};
type Product = TrialMenuItem & {
  id: string;
  prepareOnVerification?: boolean;
  pendingPhoto?: string;
  manualPhoto?: boolean;
  imageError?: string;
};
type MenuJob = 'reading' | 'generating' | 'uploading';
const makeId = () => crypto.randomUUID();
export const MAX_SIGNUP_PRODUCTS = 100;

function productKey(item: Pick<TrialMenuItem, 'name' | 'category' | 'description' | 'price'>) {
  const normalize = (s: string) =>
    s.normalize('NFKC').trim().toLocaleLowerCase('pt-BR').replace(/\s+/g, ' ');
  return JSON.stringify([
    normalize(item.name),
    normalize(item.category),
    normalize(item.description),
    item.price,
  ]);
}

async function pageFingerprint(image: string, mode: PhotoMode) {
  if (!crypto.subtle) return mode + image;
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(image));
  return (
    mode + Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, '0')).join('')
  );
}

export function useSignupMenu() {
  const [files, setFiles] = useState<MenuFile[]>([]);
  const [items, setItems] = useState<Product[]>([]);
  const [session, setSession] = useState<TrialMenuSession | null>(null);
  const [selection, setSelection] = useState<Set<string> | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [job, setJob] = useState<MenuJob | null>(null);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);

  function addFiles(selection: File[], mode: PhotoMode) {
    setError('');
    const valid = selection.filter(
      (file) =>
        ['image/png', 'image/jpeg', 'image/webp'].includes(file.type) &&
        file.size <= 5 * 1024 * 1024,
    );
    if (valid.length !== selection.length)
      setError('Escolha arquivos JPG, PNG ou WebP de até 5 MB cada.');
    setFiles((current) => {
      const additions = [...new Set(valid)].filter(
        (file) => !current.some((entry) => entry.file === file && entry.mode === mode),
      );
      return [
        ...current,
        ...additions.map((file) => ({ id: makeId(), file, mode, processed: false })),
      ];
    });
  }

  function addProduct() {
    setItems((current) => [
      ...current,
      {
        id: makeId(),
        name: '',
        description: '',
        category: 'Cardápio',
        price: null,
        imageId: null,
        image: null,
        prepareOnVerification: !session,
      },
    ]);
  }

  function edit(id: string, values: Partial<Omit<Product, 'id'>>) {
    setItems((current) => current.map((item) => (item.id === id ? { ...item, ...values } : item)));
  }

  function stop() {
    controller.current?.abort();
    controller.current = null;
    setJob(null);
    setError('');
    setNotice('');
    setFiles((current) =>
      current.map((file) => (file.error ? { ...file, error: undefined } : file)),
    );
  }

  async function run(kind: MenuJob, work: (signal: AbortSignal) => Promise<void>) {
    if (controller.current) return;
    const request = new AbortController();
    controller.current = request;
    setJob(kind);
    setError('');
    try {
      await work(request.signal);
    } catch (cause) {
      if (!request.signal.aborted)
        setError(
          trialRequestError(
            cause,
            cause instanceof Error && !isAxiosError(cause)
              ? cause.message
              : 'Não foi possível preparar o cardápio. Tente novamente.',
          ),
        );
    } finally {
      if (controller.current === request) {
        controller.current = null;
        setJob(null);
        setNotice('');
      }
    }
  }

  function updateFile(id: string, values: Partial<MenuFile>) {
    setFiles((current) => current.map((file) => (file.id === id ? { ...file, ...values } : file)));
  }

  async function sendPhoto(
    verified: TrialMenuSession,
    item: Product,
    image: string,
    signal: AbortSignal,
  ) {
    setNotice(`Enviando a foto de ${item.name.trim() || 'seu produto'}…`);
    try {
      const photo = await uploadTrialProductPhoto(verified.menuToken, image, signal);
      if (!signal.aborted)
        edit(item.id, {
          ...photo,
          manualPhoto: true,
          pendingPhoto: undefined,
          imageError: undefined,
        });
    } catch (cause) {
      if (!signal.aborted)
        edit(item.id, {
          imageError: trialRequestError(
            cause,
            'Não foi possível enviar a foto. Tente novamente ou escolha outra imagem.',
          ),
        });
    }
  }

  function choosePhoto(item: Product, file: File, review: boolean) {
    void run('uploading', async (signal) => {
      setNotice('Preparando a foto escolhida…');
      let image: string;
      try {
        image = await createPersistentImageDataUrl(file, 1280);
      } catch (cause) {
        if (!signal.aborted)
          edit(item.id, {
            imageError:
              cause instanceof Error ? cause.message : 'Não foi possível abrir a foto escolhida.',
          });
        return;
      }
      if (signal.aborted) return;
      edit(item.id, { pendingPhoto: image, imageError: undefined });
      if (session && review) await sendPhoto(session, item, image, signal);
    });
  }

  function retryPhoto(item: Product) {
    const image = item.pendingPhoto;
    if (session && image)
      void run('uploading', (signal) => sendPhoto(session, item, image, signal));
  }

  function removePhoto(id: string) {
    edit(id, {
      image: null,
      imageId: null,
      manualPhoto: false,
      pendingPhoto: undefined,
      imageError: undefined,
      prepareOnVerification: false,
    });
  }

  function readFiles(verified: TrialMenuSession, onlyFileId?: string) {
    setSession(verified);
    const pending = files.filter(
      (file) => !file.processed && (!onlyFileId || file.id === onlyFileId),
    );
    const typed = items.filter((item) => item.prepareOnVerification && item.name.trim());
    if (!pending.length && !typed.length && !items.some((item) => item.pendingPhoto)) return;
    void run('reading', async (signal) => {
      const seen = new Set(files.filter((file) => file.processed).map((file) => file.fingerprint));
      const draft = items.map((item) =>
        item.prepareOnVerification ? { ...item, prepareOnVerification: false } : item,
      );
      if (typed.length) setItems([...draft]);
      const byKey = new Set(draft.map(productKey));
      const toPhotograph = new Set(typed.map((item) => item.id));
      for (const [index, { id, file, mode }] of pending.entries()) {
        setNotice(`Lendo ${file.name} (${index + 1} de ${pending.length})…`);
        updateFile(id, { error: undefined });
        try {
          const image = await createMenuReadingImage(file);
          const fingerprint = await pageFingerprint(image, mode);
          if (signal.aborted) return;
          if (seen.has(fingerprint)) {
            updateFile(id, { processed: true, fingerprint, result: 'Foto repetida, já lida.' });
            continue;
          }
          const found = await readTrialMenuPhoto(verified.menuToken, image, mode, signal);
          if (signal.aborted) return;
          if (!found.length) {
            updateFile(id, {
              error: 'Nenhum produto identificado. Tente novamente ou escolha outra foto.',
            });
            continue;
          }
          seen.add(fingerprint);
          for (const product of found) {
            const key = productKey(product);
            if (byKey.has(key)) continue;
            const item = { ...product, id: makeId(), image: null, imageId: null };
            byKey.add(key);
            draft.push(item);
            toPhotograph.add(item.id);
          }
          setItems([...draft]);
          const count = found.length;
          updateFile(id, {
            processed: true,
            fingerprint,
            result: `${count} ${count === 1 ? 'produto identificado' : 'produtos identificados'}.`,
          });
        } catch (cause) {
          if (signal.aborted) return;
          updateFile(id, {
            error: trialRequestError(
              cause,
              cause instanceof Error && !isAxiosError(cause)
                ? cause.message
                : 'Falha ao ler a foto. Tente novamente.',
            ),
          });
          if (isAxiosError(cause) && [401, 403, 409, 429].includes(cause.response?.status ?? 0))
            break;
        }
      }
      if (draft.length > MAX_SIGNUP_PRODUCTS || selection) {
        setSelection(
          (current) =>
            current ?? new Set(draft.slice(0, MAX_SIGNUP_PRODUCTS).map((item) => item.id)),
        );
        return;
      }
      await preparePhotos(verified, draft, signal, toPhotograph);
    });
  }

  async function preparePhotos(
    verified: TrialMenuSession,
    products: Product[],
    signal: AbortSignal,
    toPhotograph?: Set<string>,
  ) {
    for (const item of products) {
      if (signal.aborted) return;
      if (item.pendingPhoto) {
        setJob('uploading');
        await sendPhoto(verified, item, item.pendingPhoto, signal);
      }
    }
    const missing = products.filter(
      (item) =>
        !item.image &&
        !item.pendingPhoto &&
        item.name.trim() &&
        (!toPhotograph || toPhotograph.has(item.id)),
    );
    if (missing.length && !signal.aborted) await generatePhotos(verified, missing, signal);
  }

  async function generatePhotos(
    verified: TrialMenuSession,
    products: Product[],
    signal: AbortSignal,
  ) {
    setJob('generating');
    for (const [index, item] of products.entries()) {
      setNotice(`Gerando a foto de ${item.name} (${index + 1} de ${products.length})…`);
      let photo;
      try {
        photo = await generateTrialProductPhoto(
          verified.menuToken,
          item.name.trim(),
          item.description.trim(),
          signal,
          item.image ? makeId() : undefined,
        );
      } catch (cause) {
        if (signal.aborted) return;
        const message = trialRequestError(
          cause,
          'Falha ao gerar a foto. Você pode tentar novamente.',
        );
        setItems((current) =>
          current.map((row) => (row.id === item.id ? { ...row, imageError: message } : row)),
        );
        if (isAxiosError(cause) && [401, 403, 409, 429].includes(cause.response?.status ?? 0))
          break;
        continue;
      }
      if (signal.aborted) return;
      setItems((current) =>
        current.map((row) =>
          row.id === item.id
            ? {
                ...row,
                imageId: photo.imageId,
                image: photo.image,
                manualPhoto: false,
                pendingPhoto: undefined,
                imageError: undefined,
              }
            : row,
        ),
      );
    }
  }

  function generate(products: Product[]) {
    if (!session || selection || !products.length) return;
    void run('generating', (signal) => generatePhotos(session, products, signal));
  }

  function toggleSelection(id: string) {
    setSelection((current) => {
      if (!current) return null;
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else if (next.size < MAX_SIGNUP_PRODUCTS) next.add(id);
      return next;
    });
  }

  function confirmSelection() {
    if (!selection?.size || selection.size > MAX_SIGNUP_PRODUCTS || !session || job) return;
    const kept = items.filter((item) => selection.has(item.id));
    setItems(kept);
    setSelection(null);
    void run('reading', (signal) => preparePhotos(session, kept, signal));
  }

  function resetSession(keepImages = true) {
    stop();
    setSession(null);
    setItems((current) =>
      current.map((item) => {
        if (keepImages && !item.manualPhoto) return item;
        return {
          ...item,
          pendingPhoto:
            item.pendingPhoto ?? (item.manualPhoto ? (item.image ?? undefined) : undefined),
          manualPhoto: false,
          image: null,
          imageId: null,
          imageError: undefined,
        };
      }),
    );
    if (!keepImages) {
      setFiles((current) => current.filter((file) => !file.processed));
    }
  }

  function clear() {
    stop();
    setItems([]);
    setFiles([]);
    setSession(null);
    setSelection(null);
  }

  function reviewedProducts(): TrialMenuProduct[] {
    if (items.some((item) => item.pendingPhoto)) {
      throw new Error(
        'Envie ou retire as fotos escolhidas que ainda estão pendentes antes de continuar.',
      );
    }
    return items.map(({ name, category, description, price, imageId }) => {
      if (
        !name.trim() ||
        !category.trim() ||
        price === null ||
        !Number.isFinite(price) ||
        price <= 0
      ) {
        throw new Error(
          'Confira o nome, a categoria e o preço de cada produto antes de continuar.',
        );
      }
      return {
        name: name.trim(),
        category: category.trim(),
        description: description.trim(),
        price,
        imageId,
      };
    });
  }

  return {
    files,
    items,
    session,
    selection,
    toggleSelection,
    confirmSelection,
    job,
    error,
    notice,
    addFiles,
    addProduct,
    edit,
    readFiles,
    generate,
    choosePhoto,
    retryPhoto,
    removePhoto,
    stop,
    clear,
    resetSession,
    reviewedProducts,
    removeFile: (id: string) => setFiles((current) => current.filter((file) => file.id !== id)),
    removeProduct: (id: string) => setItems((current) => current.filter((item) => item.id !== id)),
  };
}

export type SignupMenu = ReturnType<typeof useSignupMenu>;
