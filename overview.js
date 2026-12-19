(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.Overview=factory();})(typeof globalThis!=='undefined'?globalThis:this,function(){
'use strict';
const finite=v=>typeof v==='number'&&Number.isFinite(v)&&v>=0;
function sourceTotals(globals){const rows=globals.dashboardData.sections.filter(s=>s.metrics!==false&&Number.isFinite(s.enrolled)&&Number.isFinite(s.capacity));return totals(rows.map(s=>({...s,credits:finite(globals.sectionCredits?.[s.section])?globals.sectionCredits[s.section]:null})));}
function totals(rows){return rows.reduce((a,s)=>{a.enrollment+=s.enrolled;a.capacity+=s.capacity;a.available+=Math.max(0,s.capacity-s.enrolled);a.sections++;if(s.credits===null){a.omittedSections++;a.omittedEnrollment+=s.enrolled;}else a.sch+=s.enrolled*s.credits;return a;},{enrollment:0,capacity:0,available:0,sections:0,sch:0,omittedSections:0,omittedEnrollment:0});}
function normalize(globals,term){
 const data=globals.dashboardData;if(!data||!Array.isArray(data.sections)||!data.sections.length)throw Error('Missing or empty section dataset');
 if(data.termCode&&Number(data.termCode)!==term.code)throw Error('Unexpected semester code');
 if(!globals.sectionCredits||typeof globals.sectionCredits!=='object')throw Error('Missing credit-hour map');
 const kept=new Map(),excluded=[];
 for(const s of data.sections){
  let reason=s.metrics===false?'Source marks section excluded':/cancelled/i.test(s.note||'')?'Cancelled':!finite(s.enrolled)||!finite(s.capacity)?'Missing or invalid seat counts':s.capacity===0?'No published seat capacity':null;
  const parsed=String(s.course||'').match(/^([A-Z]+)\s+(\d+[A-Za-z]*)\s+(.*)$/);
  if(!parsed||!['ACAD','IDSN','PRIN'].includes(parsed[1]))reason=reason||'Outside ACAD, IDSN, PRIN scope';
  if(!s.section)throw Error('Section number missing');
  if(reason){excluded.push({section:String(s.section),reason});continue;}
  const row={id:term.code+':'+s.section,section:String(s.section),prefix:parsed[1],number:parsed[2],title:parsed[3].replace(/^\/\s*IDSN\s+547\s+/,''),enrolled:s.enrolled,capacity:s.capacity,note:s.note||"",instructor:s.instructor||"",credits:finite(globals.sectionCredits[s.section])?globals.sectionCredits[s.section]:null};
  const old=kept.get(row.id);if(old){if(old.enrolled!==row.enrolled||old.capacity!==row.capacity||old.prefix!==row.prefix||old.number!==row.number)throw Error('Conflicting duplicate section '+row.id);excluded.push({section:row.section,reason:'Duplicate semester-section identifier'});}else kept.set(row.id,row);
 }
 const rows=[...kept.values()];const normalized=totals(rows),reference=sourceTotals(globals);
 const mismatches=['enrollment','capacity','available','sections','sch'].filter(k=>Math.abs(normalized[k]-reference[k])>0.000001);
 return {rows,totals:normalized,reference,excluded,mismatches,snapshot:data.currentSnapshot||null};
}
function combine(terms){if(!terms.fall?.rows||!terms.spring?.rows)return null;return totals([...terms.fall.rows,...terms.spring.rows]);}
function canonicalCourseNumber(prefix,number){const compact=String(number).replace(/\s/g,'');if(prefix==='ACAD'&&/^475[ab]$/i.test(compact))return '475A / 475B';if(prefix==='ACAD'&&/^490x?$/i.test(compact))return '490';if(prefix==='ACAD'&&/^(309|324)g?$/i.test(compact))return compact.replace(/g$/i,'')+'g';return number;}
const specialTopics={
 fall:{'34153':['product','Product Management for Challenge-Based Innovation','In-person','34154'],'34154':['product','Product Management for Challenge-Based Innovation','Online','34153']},
 spring:{'34090':['detective','Building the Detective Lab: A 15-Week Studio for Designing an Agentic AI for Investigative Learning','',''],'34102':['social','Research Lab in Human-Technology Interaction: Social Computing for Collaborative Work','',''],'34150':['crowdfunding','Crowdfunding for Founders: Validation, Advertising, and GTM Launch Strategy','','34152'],'34152':['crowdfunding','Crowdfunding for Founders: Validation, Advertising, and GTM Launch Strategy','','34150'],'34153':['product','Product Management for Challenge-Based Innovation','',''],'34154':['hti','HTI Lab Supervised Research','Online',''],'34155':['hti','HTI Lab Supervised Research','In-person','']}
};
function courses(terms){
 const map=new Map();
 for(const key of ['fall','spring'])for(const r of terms[key]?.rows||[]){
  const courseNumber=canonicalCourseNumber(r.prefix,r.number);
  const special=r.prefix==='IDSN'&&String(r.number)==='599';
  const topic=special?specialTopics[key][String(r.section)]:null;
  // Unmapped special-topic sections remain separate until their topic is verified.
  const id=r.prefix+' '+courseNumber+(special?':'+(topic?.[0]||key+':'+r.section):'');
  const title=topic?.[1]||(special?(r.note||r.title)+' — Section '+r.section:r.prefix==='ACAD'&&courseNumber==='475A / 475B'?'The Garage Experience — Senior Capstone':r.title);
  if(!map.has(id))map.set(id,{prefix:r.prefix,number:courseNumber,title,titles:[],sectionDetails:special?[]:null,fall:null,spring:null});
  const c=map.get(id);
  if(!c.titles.includes(title))c.titles.push(title);
  if(!c[key])c[key]={enrollment:0,available:0,sections:0};
  c[key].enrollment+=r.enrolled;c[key].available+=Math.max(0,r.capacity-r.enrolled);c[key].sections++;
  if(special)c.sectionDetails.push({term:key,section:String(r.section),enrolled:r.enrolled,capacity:r.capacity,instructor:r.instructor||'',format:topic?.[2]||'',partner:topic?.[3]||''});
 }
 return [...map.values()].sort((a,b)=>a.prefix.localeCompare(b.prefix)||a.number.localeCompare(b.number,undefined,{numeric:true})||a.title.localeCompare(b.title));
}
function freshness(term,now=Date.now()){if(!term?.rows)return {label:'Unavailable',state:'error'};if(term.error)return {label:'Refresh failed Ã‚· saved snapshot',state:'error'};if(!term.snapshotAt||!Number.isFinite(Date.parse(term.snapshotAt)))return {label:'Refresh date unverified',state:'warning'};const age=now-Date.parse(term.snapshotAt);if(age< -3600000)return {label:'Refresh date is in the future',state:'warning'};return age>48*3600000?{label:'Outdated Ã‚· over 48 hours old',state:'warning'}:{label:'Current Ã‚· within 48 hours',state:'ok'};}
return {normalize,totals,sourceTotals,combine,courses,freshness};
});