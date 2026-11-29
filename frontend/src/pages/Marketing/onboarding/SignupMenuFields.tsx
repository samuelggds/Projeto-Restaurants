import { useState } from 'react';
import { Camera, ImagePlus, Plus, Sparkles } from 'lucide-react';
import type { SignupMenu } from './useSignupMenu';

export function SignupMenuFields({ menu, review = false }: { menu: SignupMenu; review?: boolean }) {
  const [mode, setMode] = useState<'menu' | 'product'>('menu');
  const missingPhotos = menu.items.filter((item) => !item.image && item.name.trim());
  const pendingPhotos = menu.files.filter((file) => !file.processed);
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
          ? 'Confira os nomes, descrições e preços. Os produtos abaixo vão compor o cardápio do seu restaurante na ativação.'
          : 'Envie uma foto de cada página do cardápio ou dos seus pratos. Depois de confirmar seu e-mail, você revisa os produtos e pode gerar fotos com IA. Se preferir, comece com o modelo do seu tipo de restaurante.'}
      </p>
      <fieldset className="gx-trial__fields" disabled={blocked}>
        <label>
          Tipo de foto
          <select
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
            {menu.files.map(({ id, file, processed }) => (
              <li key={id}>
                <span>
                  {file.name}
                  {processed && ' · Leitura concluída'}
                </span>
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
            ))}
          </ul>
        )}
        {review && pendingPhotos.length > 0 && menu.session && (
          <button type="button" onClick={() => menu.readFiles(menu.session!)}>
            Ler fotos pendentes
          </button>
        )}
        {menu.items.map((item, index) => (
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
            {item.image && (
              <figure>
                <img src={item.image} alt={item.name || 'Produto do cardápio'} />
                {item.generated && <figcaption>Foto ilustrativa gerada por IA</figcaption>}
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
            {review &&
              (!item.image ? (
                <button
                  type="button"
                  disabled={!item.name.trim()}
                  onClick={() => menu.generate([item])}
                >
                  <Sparkles size={16} aria-hidden="true" /> Gerar foto com IA
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => menu.edit(item.id, { imageId: null, image: null })}
                >
                  Retirar foto do produto
                </button>
              ))}
          </div>
        ))}
        <div className="gx-signup-menu__actions">
          <button type="button" disabled={menu.items.length >= 100} onClick={menu.addProduct}>
            <Plus size={17} aria-hidden="true" />
            {review || menu.items.length ? 'Adicionar produto' : 'Digitar meus produtos'}
          </button>
          {review && missingPhotos.length > 1 && (
            <button type="button" onClick={() => menu.generate(missingPhotos)}>
              <Sparkles size={17} aria-hidden="true" /> Gerar todas as fotos que faltam (
              {missingPhotos.length})
            </button>
          )}
        </div>
        {review && menu.items.length > 0 && (
          <span className="gx-trial__hint">
            A IA usa o nome e a descrição para criar uma foto ilustrativa do prato. Você também pode
            ativar com produtos sem foto.
          </span>
        )}
      </fieldset>
      {menu.job && (
        <div className="gx-signup-menu__progress">
          <span role="status">{menu.notice}</span>
          <button type="button" onClick={menu.stop}>
            {menu.job === 'generating' ? 'Interromper geração' : 'Interromper leitura'}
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
