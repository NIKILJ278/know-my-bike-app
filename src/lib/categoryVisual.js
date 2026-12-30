import { FuelIcon, WrenchIcon, ShieldIcon, BackpackIcon, PinIcon, NoteIcon } from '../components/icons/Icon.jsx'

const CATEGORY_ICON = {
  Fuel: FuelIcon,
  Service: WrenchIcon,
  Repair: WrenchIcon,
  Insurance: ShieldIcon,
  Accessories: BackpackIcon,
  Trip: PinIcon,
}

export const iconFor = (category) => CATEGORY_ICON[category] || NoteIcon
