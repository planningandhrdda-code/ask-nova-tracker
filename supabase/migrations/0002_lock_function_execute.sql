revoke execute on function public.my_role(), public.is_manager(), public.is_staff(),
  public.audit_trigger(), public.apply_report_correction() from public, anon;
revoke execute on function public.audit_trigger(), public.apply_report_correction() from authenticated;
