export interface ImageMatch {
  fileName: string;
  lotNumber: string;
  sequence: number | null;
}

export function matchImageName(fileName: string, lotNumbers: string[]): ImageMatch {
  const match = /^(.*)-([1-9]\d*)\.(?:jpe?g|png|webp)$/i.exec(fileName);
  const sequence = match ? Number(match[2]) : null;
  return {
    fileName,
    lotNumber: match && lotNumbers.includes(match[1]) ? match[1] : '',
    sequence: sequence !== null && Number.isSafeInteger(sequence) ? sequence : null,
  };
}

export function imageConflict(item: ImageMatch, items: ImageMatch[]): boolean {
  return (
    !!item.lotNumber &&
    item.sequence !== null &&
    items.filter((other) => other.lotNumber === item.lotNumber && other.sequence === item.sequence)
      .length > 1
  );
}
