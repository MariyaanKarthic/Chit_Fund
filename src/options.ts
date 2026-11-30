// Shared dropdown options with Lucide icons.
import { Banknote, CircleAlert, CircleCheck, CircleDashed, Clock, FileText, Gavel, Landmark, Layers, Smartphone, UserCheck, UserX } from 'lucide-react';
import type { Option } from './Dropdown';
import type { MonthStatus, PayMode } from './engine/collections';
import type { ChitType } from './engine/schedule';

export const PAY_MODE_OPTIONS: Option<PayMode>[] = [
  { value: 'cash', label: 'Cash', icon: Banknote },
  { value: 'upi', label: 'UPI', icon: Smartphone },
  { value: 'cheque', label: 'Cheque', icon: FileText },
  { value: 'bank', label: 'Bank transfer', icon: Landmark },
];

export const STATUS_OPTIONS: Option<MonthStatus>[] = [
  { value: 'paid', label: 'Paid', icon: CircleCheck },
  { value: 'part', label: 'Part paid', icon: CircleDashed },
  { value: 'due', label: 'Due', icon: Clock },
  { value: 'late', label: 'Late', icon: CircleAlert },
];

export const CHIT_TYPE_OPTIONS: Option<ChitType>[] = [
  { value: 'bid', label: 'Bid amount chit (ஏலச்சீட்டு)', icon: Gavel },
  { value: 'fixed', label: 'Fixed amount chit', icon: Layers },
];

export const MEMBER_STATUS_OPTIONS: Option<'active' | 'stopped'>[] = [
  { value: 'active', label: 'Paying', icon: UserCheck },
  { value: 'stopped', label: 'Stopped paying', icon: UserX },
];
