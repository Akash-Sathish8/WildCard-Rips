/**
 * The Packs tab (PacksView.swift): For Him, For Her and the Vault. Two designs on one state
 * (usePacksScreen): the hand on phones (surface/phone/PhonePacks), the showroom on desks
 * (surface/desk/DeskPacks).
 *
 * For Her is the vanity look (lib/look.ts): the page turns blush and the same boxes are drawn in
 * the vanity colours (art/packTheme.ts vanityTheme).
 */
import { PhonePacks } from '../../surface/phone/PhonePacks';
import { DeskPacks } from '../../surface/desk/DeskPacks';
import { useSurface } from '../../surface/surface';
import { DepositSheet } from '../wallet/DepositSheet';
import { usePacksScreen } from './usePacksScreen';
import './packs.css';

export default function PacksView() {
  const s = usePacksScreen();
  const surface = useSurface();
  return (
    <>
      {surface === 'desk' ? <DeskPacks s={s} /> : <PhonePacks s={s} />}
      <DepositSheet open={s.addingFunds} onClose={() => s.setAddingFunds(false)} />
    </>
  );
}
