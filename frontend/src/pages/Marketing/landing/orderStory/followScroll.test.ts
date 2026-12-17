import { describe, expect, it } from 'vitest';

import { followScroll } from './followScroll';

describe('rolagem da jornada de um pedido', () => {
  const unit = 900;
  const frame = 1000 / 60;

  it('suaviza os saltos da roda e acompanha o toque com menos atraso', () => {
    const mouse = followScroll(0, 0.15, frame, unit, false);
    const touch = followScroll(0, 0.15, frame, unit, true);
    expect(mouse).toBeGreaterThan(0);
    expect(touch).toBeGreaterThan(mouse);
    expect(touch).toBeLessThan(0.15);
  });

  it.each([false, true])('mantém o mesmo ritmo em 60 e 120 Hz (toque: %s)', (touch) => {
    const half = followScroll(1, 1.2, frame / 2, unit, touch);
    expect(followScroll(half, 1.2, frame / 2, unit, touch)).toBeCloseTo(
      followScroll(1, 1.2, frame, unit, touch),
      9,
    );
  });

  it.each([false, true])(
    'inverte o sentido sem ultrapassar o alvo e para no fim (toque: %s)',
    (touch) => {
      let p = followScroll(1, 1.3, frame, unit, touch);
      for (let i = 0; i < 25; i++) {
        const next = followScroll(p, 0.9, frame, unit, touch);
        expect(next).toBeGreaterThanOrEqual(0.9);
        expect(next).toBeLessThanOrEqual(p);
        p = next;
      }
      expect(p).toBe(0.9);
    },
  );

  it('acompanha saltos grandes sem percorrer capítulos intermediários', () => {
    expect(followScroll(0, 3.55, frame, unit, false)).toBe(3.55);
    expect(followScroll(2.09, 0, frame, unit, true)).toBe(0);
  });
});
