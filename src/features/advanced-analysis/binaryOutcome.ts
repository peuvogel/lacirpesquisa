import { numericCell } from './dataset';

export function encodeBinaryOutcome(values: string[], eventValue?: string): number[] {
  if (eventValue !== undefined) {
    const levels = new Set(values.map((value) => value.trim()));
    if (levels.size !== 2 || !levels.has(eventValue.trim())) {
      throw new Error('O desfecho deve ter duas categorias e incluir a categoria de evento informada.');
    }
    return values.map((value) => Number(value.trim() === eventValue.trim()));
  }
  const encoded = values.map(numericCell);
  if (encoded.some((value) => value !== 0 && value !== 1)) {
    throw new Error('Use um desfecho 0/1 ou informe qual categoria representa o evento.');
  }
  return encoded as number[];
}
