create or replace function public.line_rich_menu_config_valid(p_config jsonb)
returns boolean language plpgsql immutable set search_path = '' as $$
declare
  button jsonb;
begin
  if jsonb_typeof(p_config) is distinct from 'object'
     or jsonb_typeof(p_config -> 'buttons') is distinct from 'array'
     or jsonb_array_length(p_config -> 'buttons') <> 3 then
    return false;
  end if;
  for button in select value from jsonb_array_elements(p_config -> 'buttons') as entry(value) loop
    if jsonb_typeof(button) is distinct from 'object'
       or jsonb_typeof(button -> 'label') is distinct from 'string'
       or char_length(btrim(button ->> 'label')) not between 1 and 20
       or jsonb_typeof(button -> 'action') is distinct from 'object'
       or (button -> 'action' ->> 'type') is null
       or (button -> 'action' ->> 'type') not in ('booking', 'browse', 'contact') then
      return false;
    end if;
  end loop;
  return true;
end;
$$;
revoke all on function public.line_rich_menu_config_valid(jsonb) from public, anon, authenticated;
