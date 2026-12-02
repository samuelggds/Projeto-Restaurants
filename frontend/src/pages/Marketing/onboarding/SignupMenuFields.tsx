import { useState } from 'react';
import { Camera, ImagePlus, Plus, Sparkles } from 'lucide-react';
import { MAX_SIGNUP_PRODUCTS, type SignupMenu } from './useSignupMenu';

export function SignupMenuFields({ menu, review = false }: { menu: SignupMenu; review?: boolean }) {
  const [mode, setMode] = useState<'menu' | 'product'>('menu');
  const missingPhotos = menu.items.filter(
    (item) => !item.image && !item.pendingPhoto && item.name.trim(),
  );
  const pendingPhotos = menu.files.filter((file) => !file.processed);
  const pages = menu.files.filter((file) => file.mode === 'menu').map((file) => file.id);
  const blocked = Boolean(menu.job);
  const accept = 'image/jpeg,image/png,image/webp';

  return (
    <section className="gx-signup-menu" aria-labelledby="gx-signup-menu-title">
      <h2 id="gx-signup-menu-title">
        {review ? 'Revise seu cardápio' : 'Seu cardápio por foto'}{' '}
        {!review && <span>Opcional</span>}
      </h2>
      <p>
        {review
          ? 'Confira os nomes, descrições e preços. Os produtos abaixo vão compor o cardápio do seu restaurante.'
          : 'Envie fotos das páginas do cardápio ou dos pratos, ou digite seus produtos. Você pode escolher uma foto do aparelho para cada produto. Após confirmar o e-mail, a IA lê as páginas e gera fotos pelo nome e pela descrição dos pratos que ainda estão sem imagem.'}
      </p>
      <fieldset className="gx-trial__fields" disabled={blocked}>
        <label>
          Tipo de foto
          <select
            name="photoMode"
            value={mode}
            onChange={(e) => setMode(e.target.value === 'product' ? 'product' : 'menu')}
          >
            <option value="menu">Página de cardápio</option>
            <option value="product">Foto de um produto</option>
          </select>
        </label>
        <div className="gx-signup-menu__uploads">
          <label>
            <ImagePlus size={18} aria-hidden="true" /> Selecionar fotos
            <input
              type="file"
              name="menuPhotos"
              accept={accept}
              multiple
              onChange={(e) => {
                menu.addFiles(Array.from(e.currentTarget.files || []), mode);
                e.currentTarget.value = '';
              }}
            />
          </label>
          <label>
            <Camera size={18} aria-hidden="true" /> Tirar foto
            <input
              type="file"
              name="menuCamera"
              accept={accept}
              capture="environment"
              onChange={(e) => {
                menu.addFiles(Array.from(e.currentTarget.files || []), mode);
                e.currentTarget.value = '';
              }}
            />
          </label>
        </div>
        <span className="gx-trial__hint">JPG, PNG ou WebP, até 5 MB por foto.</span>
        {menu.files.length > 0 && (
          <ul className="gx-signup-menu__files">
            {menu.files.map(({ id, file, processed, result, error, mode }) => {
              const page = pages.indexOf(id) + 1;
              const label =
                mode === 'product'
                  ? 'Foto de produto'
                  : page === 1
                    ? 'Frente · Página 1'
                    : page === 2
                      ? 'Verso · Página 2'
                      : `Página ${page}`;
              return (
                <li key={id}>
                  <span>
                    <strong>{label}</strong> · {file.name}
                    {' · '}
                    {error || result || 'Aguardando leitura'}
                  </span>
                  {error && menu.session && (
                    <button
                      type="button"
                      aria-label={`Tentar ler ${file.name} novamente`}
                      onClick={() => menu.readFiles(menu.session!, id)}
                    >
                      Tentar novamente
                    </button>
                  )}
                  {!processed && (
                    <button
                      type="button"
                      onClick={() => menu.removeFile(id)}
                      aria-label={`Remover ${file.name}`}
                    >
                      Remover
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {review && pendingPhotos.length > 0 && menu.session && (
          <button type="button" onClick={() => menu.readFiles(menu.session!)}>
            Ler fotos pendentes
          </button>
        )}
        {menu.selection && review && (
          <fieldset className="gx-trial__fields">
            <legend>Escolha os produtos do seu cardápio</legend>
            <p>
              Você importou {menu.items.length} produtos. Marque até {MAX_SIGNUP_PRODUCTS} para
              cadastrar. As fotos que faltarem serão geradas depois de confirmar.
            </p>
            <strong>
              {menu.selection.size} de {MAX_SIGNUP_PRODUCTS} selecionados
            </strong>
            {menu.items.map((item) => (
              <label className="gx-trial__agree" key={item.id}>
                <input
                  type="checkbox"
                  checked={menu.selection!.has(item.id)}
                  disabled={
                    !menu.selection!.has(item.id) && menu.selection!.size >= MAX_SIGNUP_PRODUCTS
                  }
                  onChange={() => menu.toggleSelection(item.id)}
                />
                <span>
                  {item.name} · {item.category}
                  {item.description && ' · ' + item.description}
                  {' · '}
                  {item.price == null
                    ? 'Preço a revisar'
                    : item.price.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
                </span>
              </label>
            ))}
            <button type="button" disabled={!menu.selection.size} onClick={menu.confirmSelection}>
              Confirmar seleção
            </button>
          </fieldset>
        )}
        {!(review && menu.selection) &&
          menu.items.map((item, index) => (
            <div
              key={item.id}
              className="gx-signup-menu__product"
              role="group"
              aria-label={`Produto ${index + 1}`}
            >
              <div className="gx-signup-menu__item-title">
                <strong>Produto {index + 1}</strong>
                <button
                  type="button"
                  onClick={() => menu.removeProduct(item.id)}
                  aria-label={`Remover produto ${index + 1}`}
                >
                  Remover
                </button>
              </div>
              {(item.pendingPhoto || item.image) && (
                <figure>
                  <img
                    src={item.pendingPhoto || item.image || undefined}
                    alt={item.name || 'Produto do cardápio'}
                  />
                  <figcaption>
                    {item.pendingPhoto || item.manualPhoto
                      ? 'Foto escolhida por você'
                      : 'Foto ilustrativa gerada por IA'}
                  </figcaption>
                </figure>
              )}
              <label>
                Nome do produto
                <input
                  name={`itemName-${index}`}
                  value={item.name}
                  maxLength={160}
                  required={review}
                  onChange={(e) => menu.edit(item.id, { name: e.target.value })}
                />
              </label>
              <label>
                Descrição do produto
                <textarea
                  value={item.description}
                  name={`itemDescription-${index}`}
                  maxLength={1000}
                  placeholder="Ingredientes, porção e apresentação"
                  onChange={(e) => menu.edit(item.id, { description: e.target.value })}
                />
              </label>
              <div className="gx-trial__pair">
                <label>
                  Categoria do produto
                  <input
                    value={item.category}
                    name={`itemCategory-${index}`}
                    maxLength={120}
                    required={review}
                    onChange={(e) => menu.edit(item.id, { category: e.target.value })}
                  />
                </label>
                <label>
                  Preço em reais
                  <input
                    type="number"
                    name={`itemPrice-${index}`}
                    value={item.price ?? ''}
                    min="0.01"
                    max="100000"
                    step="0.01"
                    required={review}
                    onChange={(e) =>
                      menu.edit(item.id, {
                        price: Number.isFinite(e.target.valueAsNumber)
                          ? e.target.valueAsNumber
                          : null,
                      })
                    }
                  />
                </label>
              </div>
              <div className="gx-signup-menu__uploads">
                <label>
                  <ImagePlus size={17} aria-hidden="true" />{' '}
                  {item.pendingPhoto || item.image
                    ? 'Trocar foto do produto'
                    : 'Escolher foto do produto'}
                  <input
                    type="file"
                    name={`itemPhoto-${index}`}
                    accept={accept}
                    onChange={(event) => {
                      const file = event.currentTarget.files?.[0];
                      event.currentTarget.value = '';
                      if (file) menu.choosePhoto(item, file, review);
                    }}
                  />
                </label>
                {review && (
                  <button
                    type="button"
                    disabled={!item.name.trim()}
                    onClick={() => menu.generate([item])}
                  >
                    <Sparkles size={16} aria-hidden="true" />{' '}
                    {item.image || item.pendingPhoto ? 'Refazer foto com IA' : 'Gerar foto com IA'}
                  </button>
                )}
                {(item.pendingPhoto || item.image) && (
                  <button type="button" onClick={() => menu.removePhoto(item.id)}>
                    Retirar foto do produto
                  </button>
                )}
              </div>
              {item.imageError && <p role="alert">{item.imageError}</p>}
              {review && item.pendingPhoto && !menu.job && (
                <div className="gx-signup-menu__actions">
                  <span>A foto escolhida aguarda envio.</span>
                  <button type="button" onClick={() => menu.retryPhoto(item)}>
                    Tentar enviar foto novamente
                  </button>
                  {item.image && (
                    <button
                      type="button"
                      onClick={() =>
                        menu.edit(item.id, { pendingPhoto: undefined, imageError: undefined })
                      }
                    >
                      Manter foto anterior
                    </button>
                  )}
                </div>
              )}
              {review && !item.imageError && !item.image && !item.pendingPhoto && (
                <span>Foto pendente</span>
              )}
            </div>
          ))}
        <div className="gx-signup-menu__actions">
          <button
            type="button"
            disabled={menu.items.length >= MAX_SIGNUP_PRODUCTS}
            onClick={menu.addProduct}
          >
            <Plus size={17} aria-hidden="true" />
            {review || menu.items.length ? 'Adicionar produto' : 'Digitar meus produtos'}
          </button>
          {review && !menu.selection && missingPhotos.length > 1 && (
            <button type="button" onClick={() => menu.generate(missingPhotos)}>
              <Sparkles size={17} aria-hidden="true" /> Gerar todas as fotos que faltam (
              {missingPhotos.length})
            </button>
          )}
        </div>
        {review && menu.items.length > 0 && (
          <span className="gx-trial__hint">
            Você pode escolher uma foto do aparelho, gerar uma ilustração com IA pelo nome e pela
            descrição do prato ou continuar sem foto.
          </span>
        )}
      </fieldset>
      {menu.job && (
        <div className="gx-signup-menu__progress">
          <span role="status">{menu.notice}</span>
          <button type="button" onClick={menu.stop}>
            {menu.job === 'uploading'
              ? 'Interromper envio'
              : menu.job === 'generating'
                ? 'Interromper geração'
                : 'Interromper leitura'}
          </button>
        </div>
      )}
      {menu.error && (
        <p role="alert" className="gx-trial__error">
          {menu.error}
        </p>
      )}
    </section>
  );
}
