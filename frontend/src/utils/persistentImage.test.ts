import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  checkImageFile,
  createMenuReadingImage,
  createPersistentImageDataUrl,
  isPersistentImageSource,
  optimizePersistentImageDataUrl,
  PERSISTENT_IMAGE_MAX_DATA_URL_LENGTH,
} from './persistentImage';

describe('persistent image validation', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('reconhece apenas fontes persistíveis suportadas', () => {
    expect(isPersistentImageSource('https://cdn.example.com/logo.webp')).toBe(true);
    expect(isPersistentImageSource('data:image/png;base64,iVBORw0KGgo=')).toBe(true);
    expect(isPersistentImageSource('blob:http://localhost/logo')).toBe(false);
  });

  it('rejeita formato não suportado antes de ler o arquivo', async () => {
    const file = new File(['gif'], 'logo.gif', { type: 'image/gif' });
    await expect(createPersistentImageDataUrl(file)).rejects.toThrow(/JPG, PNG ou WebP/);
  });

  it.each([
    ['prato.JPG', 'image/jpeg'], ['prato.jpeg', 'image/jpeg'],
    ['prato.PNG', 'image/png'], ['prato.WebP', 'image/webp'],
  ])('aceita a seleção de %s quando o navegador omite o MIME', (name, mimeType) => {
    expect(checkImageFile(new File([], name))).toEqual({ mimeType });
  });

  it.each([
    ['prato.webp', 'video/webm'], ['prato.jpg', 'image/svg+xml'],
    ['prato.png', 'application/octet-stream'], ['prato.webp.svg', ''], ['jpeg', ''],
  ])('recusa seleção com extensão ou tipo incompatível: %s %s', async (name, type) => {
    const file = new File([], name, { type });
    expect(checkImageFile(file).error).toMatch(/JPG, PNG ou WebP/);
    await expect(createMenuReadingImage(file)).rejects.toThrow(/JPG, PNG ou WebP/);
  });

  it('rejeita um SVG renomeado e uma imagem sem MIME acima do limite', async () => {
    await expect(createMenuReadingImage(new File(['<svg/>'], 'foto.webp'))).rejects.toThrow(/imagem válida/);
    const large = new File([new Uint8Array(5 * 1024 * 1024 + 1)], 'foto.jpeg');
    expect(checkImageFile(large).error).toMatch(/5 MB/);
    await expect(createPersistentImageDataUrl(large)).rejects.toThrow(/5 MB/);
  });

  it('decodifica os bytes de uma foto sem MIME antes de persistir', async () => {
    const input = vi.fn();
    vi.stubGlobal('Image', class {
      onerror: (() => void) | null = null;
      set src(value: string) {
        input(value);
        queueMicrotask(() => this.onerror?.());
      }
    });
    await expect(createPersistentImageDataUrl(new File(['RIFF0000WEBP'], 'foto.webp')))
      .rejects.toThrow(/imagem válida/);
    expect(input).toHaveBeenCalledWith(expect.stringMatching(/^data:image\/webp;base64,/));
  });

  it('rejeita arquivo maior que 5 MB antes do processamento', async () => {
    const file = new File([new Uint8Array(5 * 1024 * 1024 + 1)], 'capa.png', {
      type: 'image/png',
    });
    await expect(createPersistentImageDataUrl(file)).rejects.toThrow(/no máximo 5 MB/);
  });

  it('compacta a imagem de forma assíncrona sem bloquear com toDataURL', async () => {
    class LoadedImage {
      naturalWidth = 640;
      naturalHeight = 360;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;

      set src(_value: string) {
        queueMicrotask(() => this.onload?.());
      }
    }

    vi.stubGlobal('Image', LoadedImage);
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      drawImage: vi.fn(),
      imageSmoothingEnabled: false,
      imageSmoothingQuality: 'low',
      filter: '',
    } as unknown as CanvasRenderingContext2D);
    const toDataUrl = vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL');
    const toBlob = vi
      .spyOn(HTMLCanvasElement.prototype, 'toBlob')
      .mockImplementation((callback) => callback(new Blob(['webp'], { type: 'image/webp' })));

    const result = await createPersistentImageDataUrl(
      new File(['source'], 'produto.png', { type: 'image/png' }),
    );

    expect(result).toMatch(/^data:image\/webp;base64,/);
    expect(toBlob).toHaveBeenCalledOnce();
    expect(toDataUrl).not.toHaveBeenCalled();
  });

  it('otimiza data URL gerada por IA dentro do orçamento persistível', async () => {
    class LoadedImage {
      naturalWidth = 1024;
      naturalHeight = 1024;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;

      set src(_value: string) {
        queueMicrotask(() => this.onload?.());
      }
    }

    vi.stubGlobal('Image', LoadedImage);
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      drawImage: vi.fn(),
      imageSmoothingEnabled: false,
      imageSmoothingQuality: 'low',
      filter: '',
    } as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((callback) =>
      callback(new Blob(['webp'], { type: 'image/webp' })),
    );

    const result = await optimizePersistentImageDataUrl(
      'data:image/png;base64,' + 'A'.repeat(900_000),
      1024,
      { targetWidth: 1024, targetHeight: 1024 },
    );

    expect(result).toMatch(/^data:image\/webp;base64,/);
    expect(result.length).toBeLessThanOrEqual(PERSISTENT_IMAGE_MAX_DATA_URL_LENGTH);
  });

  it('rejeita data URL não persistível antes de tentar renderizar', async () => {
    await expect(optimizePersistentImageDataUrl('https://cdn.test/imagem.png')).rejects.toThrow(
      /formato persistível/i,
    );
  });

  it('preserva detalhes de páginas de cardápio maiores que uma imagem comum do painel', async () => {
    vi.stubGlobal('Image', class {
      naturalWidth = 2000;
      naturalHeight = 3000;
      onload: (() => void) | null = null;

      set src(_value: string) {
        queueMicrotask(() => this.onload?.());
      }
    });
    const drawImage = vi.fn();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      drawImage,
    } as unknown as CanvasRenderingContext2D);
    const page = new Blob([new Uint8Array(600_000)], { type: 'image/webp' });
    const encode = vi.spyOn(HTMLCanvasElement.prototype, 'toBlob')
      .mockImplementation(callback => callback(page));
    const source = new File(['frente'], 'frente.jpg', { type: 'image/jpeg' });
    const result = await createMenuReadingImage(source);
    expect(drawImage).toHaveBeenCalledWith(expect.anything(), 0, 0, 1200, 1800);
    expect(encode).toHaveBeenCalledOnce();
    expect(result.length).toBeGreaterThan(PERSISTENT_IMAGE_MAX_DATA_URL_LENGTH);
    expect(result.length).toBeLessThanOrEqual(2_400_000);
    await expect(createPersistentImageDataUrl(source)).rejects.toThrow(/grande/);
  });

});
