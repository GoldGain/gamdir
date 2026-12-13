-- Correct expert catalog compensation and device routing to the requested production bands.
UPDATE public.gamdir_tasks
SET pay_rate_usd = CASE
  WHEN project_code LIKE 'LID-%' THEN 20.00
  WHEN project_code LIKE 'SEG-%' THEN 35.00
  WHEN project_code LIKE 'VAT-%' THEN 10.00
  WHEN project_code LIKE 'HDI-%' THEN 8.00
  WHEN project_code LIKE 'LOG-%' THEN 12.00
  ELSE pay_rate_usd
END,
device_requirement = CASE
  WHEN project_code LIKE 'LID-%' OR project_code LIKE 'SEG-%' OR project_code LIKE 'VAT-%' OR project_code LIKE 'HDI-%' OR project_code LIKE 'LOG-%' THEN 'desktop'
  ELSE device_requirement
END
WHERE project_code LIKE 'LID-%'
   OR project_code LIKE 'SEG-%'
   OR project_code LIKE 'VAT-%'
   OR project_code LIKE 'HDI-%'
   OR project_code LIKE 'LOG-%';
