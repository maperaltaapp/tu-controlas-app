/* Deterministic proposal, not an installed migration. */
'use strict';
const fs=require('node:fs'),path=require('node:path');
const here=__dirname,root=path.join(here,'../..');
const files=['work-restore-envelope-lab','work-restore-reference-lab','work-restore-transaction-lab','work-restore-receipt-lab','work-restore-review-lab'];
const read=file=>fs.readFileSync(file,'utf8').trim();
const unwrap=input=>input.replace(/^([^]*?)^begin;\s*$/im,'$1').replace(/^commit;\s*$/im,'').trim();
const rename=input=>input.replace(/(\btc_[a-z_]+)_lab\b/g,'$1_v1_private')
 .replaceAll('tc_lab_work_restore_results','tc_work_restore_v1_result')
 .replaceAll('tc_lab_work_restore_reviews','tc_work_restore_v1_review')
 .replaceAll('tc-one-work-qalab-v1','tc-one-work-v1');
const guard=read(path.join(here,'report-guard.sql'));
const out=['-- BETA-F8: candidate, not an automatic migration. Empty gate by default.','begin;',
 read(path.join(here,'preflight.sql')),...files.map(n=>rename(unwrap(read(path.join(root,'drafts',n+'.sql'))))),
 unwrap(guard),read(path.join(here,'api.sql')),"notify pgrst, 'reload schema';","commit;",""].join('\n\n');
fs.writeFileSync(path.join(here,'candidate.sql'),out);
