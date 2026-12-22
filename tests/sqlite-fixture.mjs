// Node-only D1 compatibility fixture backed by real SQLite. Never import into a Worker.
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
export function fixtureDB(){
 const db=new DatabaseSync(':memory:'); db.exec('PRAGMA foreign_keys=ON;');
 const dir=new URL('../drizzle/',import.meta.url);const files=readdirSync(dir).filter(x=>x.endsWith('.sql')).sort();
 for(const file of files)for(const q of readFileSync(new URL(file,dir),'utf8').split('--> statement-breakpoint'))if(q.trim())db.exec(q);
 const make=(sql,args=[])=>({
    bind:(...a)=>make(sql,a),first:async()=>db.prepare(sql).get(...args)??null,
    all:async()=>({results:db.prepare(sql).all(...args),success:true,meta:{changes:0}}),
    run:async()=>({success:true,results:[],meta:{changes:Number(db.prepare(sql).run(...args).changes)}}),
    task:()=>{const p=db.prepare(sql);return p.columns().length?{success:true,results:p.all(...args),meta:{changes:0}}:{success:true,results:[],meta:{changes:Number(p.run(...args).changes)}};}
 });
 return {prepare:sql=>make(sql),batch:async a=>{db.exec('BEGIN');try{const r=a.map(x=>x.task());db.exec('COMMIT');return r;}catch(e){db.exec('ROLLBACK');throw e;}},close:()=>db.close()};
}
export function fixtureSnapshot(at,override={}){
 const states=['running','queued','blocked','done','idle','unknown'];
 return {schema_version:2,observed_at:at,coordinator:'running',coordinator_report:{summary:'Synthetic coordination example'},
  agents:states.map((state,i)=>({slot:i+1,state,task:'Example task '+(i+1),...(i===0?{report:{steps:[{label:'Check layout',state:'running'}]}}:{})})),
  work:[{title:'Example review',state:'queued',note:'Local fixture only'}],...override};
}
