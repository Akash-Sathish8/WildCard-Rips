/**
 * The dashboard's tables: what one row is and what every column means. The model (model.ts) makes
 * exactly these columns, the dashboard's database is created from them (serving.ts), and the Data
 * page prints them.
 */
export type Kind = 'text' | 'int' | 'cents' | 'real' | 'bool' | 'time' | 'day';
export type Column = readonly [kind: Kind, about: string];
export interface Dataset {
  title: string;
  grain: string;
  /** The Eastern day a date range applies to. Null: the table is always whole. */
  day: string | null;
  columns: Record<string, Column>;
}

const PLAYER = ['text', 'The player, as a scrambled key. It leads to nobody outside the app.'] as const;

export const DATASETS = {
  rips: {
    title: 'Packs opened',
    grain: 'One row per pack opened',
    day: 'day',
    columns: {
      rip_id: ['text', 'The pack opening.'],
      player_key: PLAYER,
      at: ['time', 'When it was opened (UTC).'],
      day: ['day', 'The Eastern day.'],
      hour: ['int', 'The Eastern hour, 0-23.'],
      dow: ['int', 'The Eastern weekday, 0 = Sunday.'],
      pack_id: ['text', 'The pack.'],
      pack: ['text', 'Its name.'],
      category: ['text', 'Its category.'],
      shelf: ['text', 'Its shelf, for a category that has more than one (him, her).'],
      price_cents: ['cents', 'What the pack cost.'],
      item: ['text', 'What came out.'],
      brand: ['text', 'Its brand.'],
      value_cents: ['cents', 'Its value when it was revealed.'],
      multiple: ['real', 'Value ÷ price.'],
      outcome: ['text', 'sold, kept, shipped (asked for or sent) or undecided.'],
      sold_for_cents: ['cents', 'What it was sold back for. Empty unless sold.'],
      sold_at: ['time', 'When it was sold back.'],
      credited_cents: ['cents', 'Paid to the player because the parcel was lost, damaged or wrong.'],
      house_cents: ['cents', 'What Wildcard kept: the price, less the sale price or the value of an item the player holds, less any parcel credit.'],
      recycled_cents: ['cents', 'The part of the price paid with money won back, not with a new deposit.'],
      rip_no: ['int', 'Which pack of the player’s this is (1 = their first).'],
      first_rip_day: ['day', 'The day of the player’s first pack.'],
      sitting: ['text', 'A run of packs by one player with under 30 minutes between them.'],
      state: ['text', 'The player’s state.'],
      creator: ['text', 'The creator whose link they signed up from.'],
    },
  },
  deposits: {
    title: 'Deposits',
    grain: 'One row per attempt to add funds',
    day: 'day',
    columns: {
      deposit_id: ['text', 'The deposit.'],
      player_key: PLAYER,
      at: ['time', 'When the money was credited, or when it was started if it never was.'],
      day: ['day', 'The Eastern day.'],
      amount_cents: ['cents', 'The amount.'],
      status: ['text', 'succeeded, failed, pending, or unfinished: checkout was opened over an hour ago and no payment was started.'],
      provider: ['text', 'How it was paid.'],
      declines: ['int', 'Declines recorded on this deposit.'],
      cost_cents: ['cents', 'What the payment cost us: the amount credited, less what reached us after Whop’s fees and sales tax. Empty until Whop’s record is read, and for a refunded deposit.'],
      reversed_cents: ['cents', 'Taken back by a refund or dispute, less anything later restored.'],
      deposit_no: ['int', 'Which successful deposit of the player’s this is. Empty unless succeeded.'],
      state: ['text', 'The player’s state.'],
      creator: ['text', 'The creator whose link they signed up from.'],
    },
  },
  withdrawals: {
    title: 'Withdrawals',
    grain: 'One row per withdrawal asked for',
    day: 'day',
    columns: {
      withdrawal_id: ['text', 'The withdrawal.'],
      player_key: PLAYER,
      at: ['time', 'When it was asked for.'],
      day: ['day', 'The Eastern day.'],
      amount_cents: ['cents', 'The amount.'],
      stage: ['text', 'waiting, sent, arrived, returned (the bank sent it back) or rejected.'],
      method: ['text', 'How it is paid out.'],
      speed: ['text', 'standard or instant.'],
      receive_cents: ['cents', 'What reaches the bank after the provider’s fee, when it has said.'],
      sent_at: ['time', 'When the money left us.'],
      sent_day: ['day', 'The Eastern day it left.'],
      arrived_at: ['time', 'When the provider said it arrived.'],
    },
  },
  shipments: {
    title: 'Shipments',
    grain: 'One row per item a player asked to be shipped',
    day: 'day',
    columns: {
      shipment_id: ['text', 'The shipment.'],
      player_key: PLAYER,
      item: ['text', 'The item.'],
      value_cents: ['cents', 'Its value when it was pulled.'],
      at: ['time', 'When it was asked for.'],
      day: ['day', 'The Eastern day.'],
      status: ['text', 'requested, shipped, delivered or canceled.'],
      fee_cents: ['cents', 'What the player paid for shipping.'],
      state: ['text', 'Where it goes.'],
      shipped_at: ['time', 'When it left.'],
      delivered_at: ['time', 'When it was delivered.'],
      credited_cents: ['cents', 'Paid to the player because it was lost, damaged or wrong.'],
    },
  },
  players: {
    title: 'Players',
    grain: 'One row per account',
    day: null,
    columns: {
      player_key: PLAYER,
      joined_at: ['time', 'When the account was made.'],
      joined_day: ['day', 'The Eastern day.'],
      state: ['text', 'Their state.'],
      age_band: ['text', 'Their age range.'],
      signup_method: ['text', 'apple, google or email.'],
      creator: ['text', 'The creator whose link they signed up from.'],
      kyc_status: ['text', 'ID check: none, pending, verified or rejected.'],
      stage: ['text', 'signed_up (no deposit yet), funded (deposited, no pack yet), active (a pack in the last 14 days), cooling (15 to 30 days ago) or gone (longer).'],
      rips: ['int', 'Packs opened.'],
      rip_days: ['int', 'Different days they opened one on.'],
      sales_cents: ['cents', 'Spent on packs.'],
      house_cents: ['cents', 'What Wildcard has kept from them.'],
      sold: ['int', 'Items sold back.'],
      kept: ['int', 'Items kept (undecided ones included).'],
      shipped: ['int', 'Items shipped or asked for.'],
      deposits: ['int', 'Successful deposits.'],
      deposited_cents: ['cents', 'Money added.'],
      reversed_cents: ['cents', 'Of that, taken back by refunds and disputes.'],
      withdrawn_cents: ['cents', 'Money sent to their bank, less any that came back.'],
      balance_cents: ['cents', 'Their balance now.'],
      owes_cents: ['cents', 'What they owe after a reversed deposit.'],
      first_deposit_at: ['time', 'Their first deposit.'],
      second_deposit_at: ['time', 'Their second deposit.'],
      first_rip_at: ['time', 'Their first pack.'],
      first_rip_day: ['day', 'The Eastern day of it.'],
      last_rip_day: ['day', 'The day of their latest pack.'],
      favorite: ['text', 'The category they open most.'],
      on_hold: ['bool', 'Payments are on hold, or the account is blocked.'],
      deleted: ['bool', 'The account was deleted.'],
    },
  },
  days: {
    title: 'Daily totals',
    grain: 'One row per Eastern day, quiet days included',
    day: 'day',
    columns: {
      day: ['day', 'The Eastern day.'],
      signups: ['int', 'Accounts made.'],
      deposits: ['int', 'Deposits credited.'],
      deposited_cents: ['cents', 'Their total.'],
      first_deposits: ['int', 'Players whose first deposit this was.'],
      reversed_cents: ['cents', 'Taken back by refunds and disputes, less restored.'],
      withdrawals: ['int', 'Withdrawals sent.'],
      withdrawn_cents: ['cents', 'Their total.'],
      returned_cents: ['cents', 'Withdrawals the bank sent back.'],
      rips: ['int', 'Packs opened.'],
      players: ['int', 'Players who opened one.'],
      sales_cents: ['cents', 'Pack sales.'],
      house_cents: ['cents', 'What Wildcard kept on those packs.'],
      balance_cents: ['cents', 'What players held in their balances at the end of the day.'],
    },
  },
  packs: {
    title: 'Packs',
    grain: 'One row per pack',
    day: null,
    columns: {
      pack_id: ['text', 'The pack.'],
      pack: ['text', 'Its name.'],
      category: ['text', 'Its category.'],
      shelf: ['text', 'Its shelf, for a category that has more than one.'],
      price_cents: ['cents', 'Its price today.'],
      status: ['text', 'draft, active, paused or archived.'],
      target: ['real', 'The share of the price it is built to give back.'],
      paused_by: ['text', 'Who paused it.'],
      paused_at: ['time', 'When.'],
    },
  },
  queue: {
    title: 'Not finished yet',
    grain: 'One row per payment or parcel still open, staff included',
    day: null,
    columns: {
      kind: ['text', 'deposit, withdrawal, payout (sent, not arrived) or shipment.'],
      id: ['text', 'Its id in the app.'],
      player_key: PLAYER,
      staff: ['bool', 'A staff account.'],
      at: ['time', 'Waiting since.'],
      amount_cents: ['cents', 'The amount, or the item’s value.'],
      item: ['text', 'The item, for a shipment.'],
      reason: ['text', 'Why it waits, when the app knows: hold or funds; delayed for a payout.'],
    },
  },
} as const satisfies Record<string, Dataset>;

export type DatasetName = keyof typeof DATASETS;
export const DATASET_NAMES = Object.keys(DATASETS) as DatasetName[];

type Value<K extends Kind> = K extends 'text' | 'time' | 'day' ? string : number;
/** A row as the dashboard's database holds it: times as ISO text, yes/no as 1 or 0. */
export type RowOf<D extends DatasetName> = { -readonly [C in keyof (typeof DATASETS)[D]['columns']]: (typeof DATASETS)[D]['columns'][C] extends readonly [infer K extends Kind, string] ? Value<K> | null : never };
export type Tables = { [D in DatasetName]: RowOf<D>[] };

/** What each headline number means: the words the dashboard shows beside it. */
export const DEFINITIONS = {
  profit: 'House kept, plus shipping fees players paid, less payment costs, less the shipping, prize, creator and other costs entered here. A prize counts at its listed value until what we paid for it is entered.',
  paymentCosts: 'Deposits credited, less what reached us after Whop’s fees and any sales tax we covered. Read from Whop for each payment. Refunded deposits are left out.',
  visits: 'People who opened the site, counted once a day each. From our own counter, without cookies. Days before it started are Cloudflare’s estimate, from a sample.',
  deposits: 'Money players added, on the Eastern day it was credited. Refunds and disputes are shown on their own line.',
  sales: 'The price of every pack opened, whatever paid for it: a new deposit or money won back. The same number as GMV in ops stats.',
  house: 'Pack sales, less what items were sold back for, less the value of items players hold, less credited parcels. Before payment fees, shipping, item sourcing and creator pay, which are not recorded here: it is not profit.',
  netCash: 'Deposits, less refunds and disputes, less withdrawals sent. Before payment fees.',
  activePlayers: 'Players who opened at least one pack.',
  newDepositors: 'Players whose first ever deposit was credited in the period.',
  owed: 'What players hold in their balances right now. It is their money: they can play it or withdraw it.',
  payback: 'What players got back (sold back, kept value and parcel credits) ÷ pack sales. The target is what each pack is built to give back; with few packs opened the two can be far apart by luck alone.',
} as const;
