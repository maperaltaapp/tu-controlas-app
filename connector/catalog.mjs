// The deployment selects this profile. Request fields and headers never select it.
const clientTools=new Set([
 'elite_list_works','elite_get_work','elite_create_work','elite_update_work',
 'elite_list_tasks','elite_create_task','elite_update_task','elite_complete_task',
 'elite_add_checklist','elite_set_checklist_item',
 'elite_list_daily_reports','elite_get_daily_report','elite_create_daily_report','elite_update_daily_report',
 'elite_list_incidents','elite_get_incident','elite_create_incident','elite_update_incident'
]);
export function catalogFor(server,profile){
 if(profile==='private')return server;
 if(profile!=='client')throw Error('Perfil del conector desconocido');
 return {registerTool(name,options,execute){
  if(!clientTools.has(name))throw Error('Herramienta fuera del catálogo de cliente');
  return server.registerTool(name,options,(...args)=>{
   if(!clientTools.has(name))throw Error('Operación no disponible');
   return execute(...args);
  });
 }};
}
