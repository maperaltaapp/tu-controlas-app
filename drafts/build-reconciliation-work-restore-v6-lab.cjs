/* Build a local candidate from the exact BETA-F8 transaction without editing its release SQL. */
'use strict';
const fs=require('node:fs'),path=require('node:path');
const base=fs.readFileSync(path.join(__dirname,'../proposals/beta-f8-work-restore/candidate.sql'),'utf8');
const parts=base.match(/create function elite_private\.tc_check_work_restore_envelope_v1_private[\s\S]*?(?=-- Local lab\. Atomic verification record)/)?.[0];
if(!parts)throw Error('No se encontró la transacción de recuperación esperada.');
function replace(text,from,to){
 if(text.split(from).length!==2)throw Error('Cambió el candidato base; hay que volver a revisar la recuperación.');
 return text.replace(from,to);
}
const sql=parts
 .replace(/create function elite_private\.tc_check_work_restore_references_v1_private\([\s\S]*?(?=create function elite_private\.tc_check_imported_work_row_v1_private)/,'')
 .replaceAll('tc_check_work_restore_envelope_v1_private','tc_check_work_restore_envelope_v6_lab')
 .replaceAll('tc_recover_work_transaction_v1_private','tc_recover_work_transaction_v6_lab')
 .replaceAll('tc_check_imported_work_row_v1_private','tc_check_imported_work_row_v6_lab');
const withKeys=replace(sql,
 "'elite_work_contractors','elite_work_economic_entries','tc_cost_forecast_snapshots','elite_history','tc_certification_checkpoints'];",
 "'elite_work_contractors','elite_work_economic_entries','tc_cost_forecast_snapshots','elite_history','tc_certification_checkpoints',\n   'tc_cost_reconciliations','tc_cost_reconciliation_adjustments'];");
const withArrays=replace(withKeys,
 " foreach table_name in array allowed loop",
 " if (selected ? 'tc_cost_reconciliations')<>(selected ? 'tc_cost_reconciliation_adjustments') then\n  raise exception 'La copia debe traer las dos tablas de conciliación juntas.';end if;\n foreach table_name in array allowed loop");
const withOptional=replace(withArrays,
 "case when table_name='tc_certification_checkpoints' then coalesce(selected->table_name,'[]'::jsonb) else selected->table_name end;",
 "case when table_name in ('tc_certification_checkpoints','tc_cost_reconciliations','tc_cost_reconciliation_adjustments')\n    then coalesce(selected->table_name,'[]'::jsonb) else selected->table_name end;");
const withOldCert=replace(withOptional,"  pending:=selected->relation_name;",
 "  pending:=case when relation_name='tc_certification_checkpoints' then coalesce(selected->relation_name,'[]'::jsonb) else selected->relation_name end;");
const final=replace(withOldCert," if done<>total then",
 " if selected ? 'tc_cost_reconciliations' then\n  done:=done+elite_private.tc_restore_reconciliation_rows_v6_lab(target_work,selected->'tc_cost_reconciliations',selected->'tc_cost_reconciliation_adjustments');\n end if;\n if done<>total then");
module.exports=final;
if(require.main===module)process.stdout.write(final);
