import { format } from 'date-fns';
import { ro } from 'date-fns/locale';

export function formatDateTime(timestamp: number) {
  return format(new Date(timestamp), 'EEE, dd MMM · HH:mm', { locale: ro });
}


