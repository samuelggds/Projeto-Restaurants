import { useEffect, useRef, useState } from 'react';
import { isAxiosError } from 'axios';
import { createPersistentImageDataUrl } from '../../../utils/persistentImage';
import {
  generateTrialProductPhoto,
  readTrialMenuPhoto,
  trialRequestError,
  type TrialMenuItem,
  type TrialMenuProduct,
  type TrialMenuSession,
} from './trialApi';

type PhotoMode = 'menu' | 'product';
type MenuFile = { id: string; file: File; mode: PhotoMode; processed: boolean };
type Product = TrialMenuItem & { id: string; generated: boolean };
const makeId = () => crypto.randomUUID();

export function useSignupMenu() {
  const [files, setFiles] = useState<MenuFile[]>([]);
  const [items, setItems] = useState<Product[]>([]);
  const [session, setSession] = useState<TrialMenuSession | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [job, setJob] = useState<'reading' | 'generating' | null>(null);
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
      const additions = valid.filter(
        (file) =>
          !current.some(
            (entry) =>
              entry.file.name === file.name &&
              entry.file.size === file.size &&
              entry.file.lastModified === file.lastModified,
          ),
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
        generated: false,
      },
    ]);
  }

  function edit(id: string, values: Partial<TrialMenuItem>) {
    setItems((current) => current.map((item) => (item.id === id ? { ...item, ...values } : item)));
  }

  function stop() {
    controller.current?.abort();
    controller.current = null;
    setJob(null);
    setNotice('');
  }

  async function run(kind: 'reading' | 'generating', work: (signal: AbortSignal) => Promise<void>) {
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

  function readFiles(verified: TrialMenuSession) {
    setSession(verified);
    const pending = files.filter((file) => !file.processed);
    if (!pending.length) return;
    void run('reading', async (signal) => {
      for (const { id, file, mode } of pending) {
        setNotice(`Lendo ${file.name}…`);
        const image = await createPersistentImageDataUrl(file, 1800);
        if (signal.aborted) return;
        const found = await readTrialMenuPhoto(verified.menuToken, image, mode, signal);
        if (signal.aborted) return;
        setFiles((current) =>
          current.map((entry) => (entry.id === id ? { ...entry, processed: true } : entry)),
        );
        setItems((current) => [
          ...current,
          ...found.map((item) => ({ ...item, id: makeId(), generated: false })),
        ]);
        if (!found.length)
          setError(
            `Nenhum produto identificado em ${file.name}. Você pode usar outra foto ou digitar os produtos.`,
          );
      }
    });
  }

  function generate(products: Product[]) {
    if (!session || !products.length) return;
    void run('generating', async (signal) => {
      const skipped: string[] = [];
      for (const [index, item] of products.entries()) {
        setNotice(`Gerando a foto de ${item.name} (${index + 1} de ${products.length})…`);
        let photo;
        try {
          photo = await generateTrialProductPhoto(
            session.menuToken,
            item.name.trim(),
            item.description.trim(),
            signal,
          );
        } catch (cause) {
          if (!isAxiosError(cause) || cause.response?.status !== 422 || products.length === 1)
            throw cause;
          skipped.push(item.name);
          setError(`Adicione uma foto própria ou deixe sem foto: ${skipped.join(', ')}.`);
          continue;
        }
        if (signal.aborted) return;
        setItems((current) =>
          current.map((row) =>
            row.id === item.id
              ? { ...row, imageId: photo.imageId, image: photo.image, generated: true }
              : row,
          ),
        );
      }
    });
  }

  function resetSession(keepImages = true) {
    stop();
    setSession(null);
    setError('');
    if (!keepImages) {
      setItems((current) =>
        current.map((item) => ({ ...item, image: null, imageId: null, generated: false })),
      );
      setFiles((current) => current.filter((file) => !file.processed));
    }
  }

  function clear() {
    stop();
    setItems([]);
    setFiles([]);
    setSession(null);
    setError('');
  }

  function reviewedProducts(): TrialMenuProduct[] {
    return items.map(({ name, category, description, price, imageId }) => {
      if (
        !name.trim() ||
        !category.trim() ||
        price === null ||
        !Number.isFinite(price) ||
        price <= 0
      ) {
        throw new Error('Confira o nome, a categoria e o preço de cada produto antes de continuar.');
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
    job,
    error,
    notice,
    addFiles,
    addProduct,
    edit,
    readFiles,
    generate,
    stop,
    clear,
    resetSession,
    reviewedProducts,
    removeFile: (id: string) => setFiles((current) => current.filter((file) => file.id !== id)),
    removeProduct: (id: string) => setItems((current) => current.filter((item) => item.id !== id)),
  };
}

export type SignupMenu = ReturnType<typeof useSignupMenu>;
