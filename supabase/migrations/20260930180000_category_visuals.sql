-- Track C, CI-C10 — optional icon and colour per category.
--
-- Both are presentation only: an icon key and a colour key from fixed
-- allowlists the app knows how to draw. NULL means "use the app's default
-- for this category". They are allowed on system categories too — the
-- existing system-row guard freezes key, kind, default flag, name and archive
-- state, not appearance. The category name always stays next to the colour,
-- so colour never carries meaning on its own.

alter table public.categories
  add column icon text,
  add column color text;

alter table public.categories
  add constraint categories_icon_check check (
    icon is null or icon in (
      'shopping-cart', 'utensils', 'car', 'home', 'zap', 'heart-pulse', 'shopping-bag',
      'film', 'graduation-cap', 'plane', 'receipt', 'circle-ellipsis', 'briefcase',
      'gift', 'wallet', 'coffee', 'baby', 'paw-print', 'dumbbell', 'smartphone',
      'shirt', 'fuel', 'bus', 'piggy-bank', 'landmark', 'music', 'book-open', 'wrench'
    )
  ),
  add constraint categories_color_check check (
    color is null or color in ('cobalt', 'turquoise', 'amber', 'coral', 'violet', 'green', 'slate', 'rose')
  );

comment on column public.categories.icon is
  'Track C, CI-C10 — optional icon key from a fixed allowlist; NULL uses the app default.';
comment on column public.categories.color is
  'Track C, CI-C10 — optional colour key from a fixed allowlist; NULL uses the app default.';
