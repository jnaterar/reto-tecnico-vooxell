import ArrowLeftSvg from './assets/arrow-left.svg?react';
import ArrowRightSvg from './assets/arrow-right.svg?react';
import CalendarSvg from './assets/calendar.svg?react';
import CheckSvg from './assets/check.svg?react';
import ChevronDownSvg from './assets/chevron-down.svg?react';
import EditSvg from './assets/edit.svg?react';
import InfoSvg from './assets/info.svg?react';
import PlusSvg from './assets/plus.svg?react';
import RefreshSvg from './assets/refresh.svg?react';
import SaveSvg from './assets/save.svg?react';
import { createIcon } from './createIcon.js';

export type { IconProps } from './createIcon.js';

export const PlusIcon = createIcon(PlusSvg, 'PlusIcon');
export const SaveIcon = createIcon(SaveSvg, 'SaveIcon');
export const RefreshIcon = createIcon(RefreshSvg, 'RefreshIcon');
export const ArrowLeftIcon = createIcon(ArrowLeftSvg, 'ArrowLeftIcon');
export const ArrowRightIcon = createIcon(ArrowRightSvg, 'ArrowRightIcon');
export const EditIcon = createIcon(EditSvg, 'EditIcon');
export const InfoIcon = createIcon(InfoSvg, 'InfoIcon');
export const ChevronDownIcon = createIcon(ChevronDownSvg, 'ChevronDownIcon');
export const CheckIcon = createIcon(CheckSvg, 'CheckIcon');
export const CalendarIcon = createIcon(CalendarSvg, 'CalendarIcon');
