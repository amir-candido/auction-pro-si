function parts(date: Date, zone: string) {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  return Object.fromEntries(formatter.formatToParts(date).map(({ type, value }) => [type, value]));
}

export function formatAuctionTime(instant: string, zone: string): string {
  const p = parts(new Date(instant), zone);
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}`;
}

export function auctionTimeChoices(local: string, zone: string): string[] {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(local);
  if (!match) return [];
  const value = `${match[1]}-${match[2]}-${match[3]}T${match[4]}:${match[5]}:${match[6] ?? '00'}`;
  const naive = Date.parse(`${value}Z`);
  if (!Number.isFinite(naive) || new Date(naive).toISOString().slice(0, 19) !== value) return [];
  const candidates = new Set<string>();
  for (let hour = -48; hour <= 48; hour += 6) {
    const sample = naive + hour * 3600000;
    const localSample = formatAuctionTime(new Date(sample).toISOString(), zone);
    const offset = Date.parse(`${localSample}Z`) - sample;
    const candidate = new Date(naive - offset).toISOString();
    if (formatAuctionTime(candidate, zone) === value) candidates.add(candidate);
  }
  return [...candidates].sort();
}
