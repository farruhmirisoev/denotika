-- Optional number of places in a group. Not enforced: the app warns when a
-- group is full and lets the coach add more anyway.
alter table public.groups add column capacity integer check(capacity between 1 and 500);
