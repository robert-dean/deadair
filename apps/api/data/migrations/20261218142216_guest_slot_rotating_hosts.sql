-- migrate:up

-- A GUEST SLOT: a slot with no host of its own, presented each night by one of a list of hosts its
-- operator chose, taking turns (`director/slot.visits.ts` § `rotaHostFor`). The point is air time for
-- the hosts who get little of it, and something fresh at the same hour every day.
--
-- The list is rows in `schedule_slot_hosts` with role `rota`, on that table's argument for rows over
-- a list of ids on the slot: a deleted persona takes its row with it, so the list never names
-- somebody who is gone. A rota row has no `days` and no `every_n`, because who presents which night
-- is dealt from the list as a whole rather than decided per person, and `position` is only the order
-- the operator wrote the list in, which the deal ignores. Nothing about the deal is stored.
alter table deadair.schedule_slot_hosts drop constraint schedule_slot_hosts_role_check;
alter table deadair.schedule_slot_hosts
    add constraint schedule_slot_hosts_role_check check (role in ('guest', 'cohost', 'rota'));

-- migrate:down

delete from deadair.schedule_slot_hosts where role = 'rota';
alter table deadair.schedule_slot_hosts drop constraint schedule_slot_hosts_role_check;
alter table deadair.schedule_slot_hosts
    add constraint schedule_slot_hosts_role_check check (role in ('guest', 'cohost'));
