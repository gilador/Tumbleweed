import{r as ae}from"./ChatPanel-B6IOAGYi.js";import{_ as $n}from"./index-Covkfi7f.js";var Pn=Object.defineProperty,Cn=Object.defineProperties,Tn=Object.getOwnPropertyDescriptors,ce=Object.getOwnPropertySymbols,tn=Object.prototype.hasOwnProperty,rn=Object.prototype.propertyIsEnumerable,Me=(n,e)=>(e=Symbol[n])?e:Symbol.for("Symbol."+n),In=Math.pow,Se=(n,e,t)=>e in n?Pn(n,e,{enumerable:!0,configurable:!0,writable:!0,value:t}):n[e]=t,R=(n,e)=>{for(var t in e||(e={}))tn.call(e,t)&&Se(n,t,e[t]);if(ce)for(var t of ce(e))rn.call(e,t)&&Se(n,t,e[t]);return n},B=(n,e)=>Cn(n,Tn(e)),$e=(n,e)=>{var t={};for(var r in n)tn.call(n,r)&&e.indexOf(r)<0&&(t[r]=n[r]);if(n!=null&&ce)for(var r of ce(n))e.indexOf(r)<0&&rn.call(n,r)&&(t[r]=n[r]);return t},_=(n,e,t)=>Se(n,typeof e!="symbol"?e+"":e,t),d=(n,e,t)=>new Promise((r,s)=>{var a=l=>{try{i(t.next(l))}catch(c){s(c)}},o=l=>{try{i(t.throw(l))}catch(c){s(c)}},i=l=>l.done?r(l.value):Promise.resolve(l.value).then(a,o);i((t=t.apply(n,e)).next())}),V=function(n,e){this[0]=n,this[1]=e},xe=(n,e,t)=>{var r=(o,i,l,c)=>{try{var u=t[o](i),y=(i=u.value)instanceof V,b=u.done;Promise.resolve(y?i[0]:i).then(h=>y?r(o==="return"?o:"next",i[1]?{done:h.done,value:h.value}:h,l,c):l({value:h,done:b})).catch(h=>r("throw",h,l,c))}catch(h){c(h)}},s=o=>a[o]=i=>new Promise((l,c)=>r(o,i,l,c)),a={};return t=t.apply(n,e),a[Me("asyncIterator")]=()=>a,s("next"),s("throw"),s("return"),a},sn=(n,e,t)=>(e=n[Me("asyncIterator")])?e.call(n):(n=n[Me("iterator")](),e={},t=(r,s)=>(s=n[r])&&(e[r]=a=>new Promise((o,i,l)=>(a=s.call(n,a),l=a.done,Promise.resolve(a.value).then(c=>o({value:c,done:l}),i)))),t("next"),t("return"),e),an={maxFileSize:4*1024*1024*1024-1,shardSize:2*1024*1024*1024},on=1179993927,ln="general.alignment",Un="split.no",cn="split.count",Fn="split.tensors.count",qn={0:1,1:1,2:2,3:2,4:4,5:4,6:4,7:1,10:8,11:8,12:8},dn=class extends Error{},Ln=class{constructor(n){this.bytes=n,_(this,"pos",0),_(this,"view"),this.view=new DataView(n.buffer,n.byteOffset,n.byteLength)}need(n){if(this.pos+n>this.bytes.byteLength)throw new dn}u32(){this.need(4);const n=this.view.getUint32(this.pos,!0);return this.pos+=4,n}u16(){this.need(2);const n=this.view.getUint16(this.pos,!0);return this.pos+=2,n}u64(){this.need(8);const n=Number(this.view.getBigUint64(this.pos,!0));return this.pos+=8,n}skip(n){this.need(n),this.pos+=n}str(){const n=this.u64();this.need(n);const e=new TextDecoder().decode(this.bytes.subarray(this.pos,this.pos+n));return this.pos+=n,e}skipValue(n){if(n===8)this.skip(this.u64());else if(n===9){const e=this.u32(),t=this.u64();if(e===8||e===9)for(let r=0;r<t;r++)this.skipValue(e);else this.skip(t*this.typeSize(e))}else this.skip(this.typeSize(n))}slice(n){return this.bytes.slice(n,this.pos)}typeSize(n){const e=qn[n];if(e===void 0)throw new Error(`Unknown GGUF type ${n}`);return e}},jn=n=>{const e=new Ln(n);if(e.u32()!==on)throw new Error("Not a GGUF file");const t=e.u32();if(t<2)throw new Error(`Unsupported GGUF version ${t}`);const r=e.u64(),s=e.u64(),a=[];let o=32,i=0,l="",c="";for(let b=0;b<s;b++){const h=e.pos,f=e.str(),N=e.u32();f===ln&&N===4?o=e.u32():f===cn&&N===2?i=e.u16():f==="general.architecture"&&N===8?l=e.str():f==="general.type"&&N===8?c=e.str():e.skipValue(N),a.push({key:f,raw:e.slice(h)})}const u=[];for(let b=0;b<r;b++){const h=e.pos,f=e.str(),N=e.u32();e.skip(N*8+4);const m=e.slice(h);u.push({name:f,raw:m,offset:e.u64()})}const y=Math.ceil(e.pos/o)*o;return{version:t,splitCount:i,arch:l,type:c,kvs:a,tensors:u,alignment:o,dataStart:y}},un=n=>d(void 0,null,function*(){let e=8388608;for(;;){e=Math.min(e,n.size);const t=new Uint8Array(yield n.slice(0,e).arrayBuffer());try{return jn(t)}catch(r){if(!(r instanceof dn)||e===n.size)throw r;e*=4}}}),On=n=>d(void 0,null,function*(){const e=yield un(n);return{arch:e.arch,type:e.type,splitCount:e.splitCount,tensorNames:e.tensors.map(t=>t.name)}}),Dn=class{constructor(){_(this,"parts",[]),_(this,"length",0)}bytes(n){this.parts.push(n),this.length+=n.byteLength}num(n,e,t){const r=new Uint8Array(e);t(new DataView(r.buffer)),this.bytes(r)}u16(n){this.num(n,2,e=>e.setUint16(0,n,!0))}u32(n){this.num(n,4,e=>e.setUint32(0,n,!0))}i32(n){this.num(n,4,e=>e.setInt32(0,n,!0))}u64(n){this.num(n,8,e=>e.setBigUint64(0,BigInt(n),!0))}str(n){const e=new TextEncoder().encode(n);this.u64(e.byteLength),this.bytes(e)}finish(n){const e=Math.ceil(this.length/n)*n,t=new Uint8Array(e);let r=0;for(const s of this.parts)t.set(s,r),r+=s.byteLength;return t}},Wn=n=>d(void 0,null,function*(){const{maxFileSize:e,shardSize:t}=an;if(n.size<e)return[n];const r=yield un(n);if(r.splitCount>1)throw new Error("A shard of a split GGUF is bigger than 4GB, please split the model into smaller shards");const{tensors:s,alignment:a,dataStart:o}=r,i=n.size-o,l=[];let c=0;s.forEach((h,f)=>{const N=f+1<s.length?s[f+1].offset:i;if(N<h.offset||f===0&&h.offset!==0)throw new Error("GGUF tensors are not stored in order");(l.length===0||N-c>t)&&(l.push([]),c=h.offset),l[l.length-1].push(h)});const u=r.kvs.find(h=>h.key===ln),y=(n.name||"model").replace(/\.gguf$/i,""),b=h=>String(h).padStart(5,"0");return l.map((h,f)=>{const N=h[0].offset,m=f+1<l.length?l[f+1][0].offset:i,p=f===0?r.kvs.filter(P=>!P.key.startsWith("split.")):u?[u]:[],g=new Dn;g.u32(on),g.u32(r.version),g.u64(h.length),g.u64(p.length+3);for(const P of p)g.bytes(P.raw);g.str(Un),g.u32(2),g.u16(f),g.str(cn),g.u32(2),g.u16(l.length),g.str(Fn),g.u32(5),g.i32(s.length);for(const P of h)g.bytes(P.raw),g.u64(P.offset-N);const A=g.finish(a),k=n.slice(o+N,o+m);return new File([A,k],`${y}-${b(f+1)}-of-${b(l.length)}.gguf`)})}),fn=1,hn={erro_evt:{name:"erro_evt",structName:"glue_msg_error",className:"GlueMsgError",fields:[{type:"str",name:"message",isNullable:!1}]},load_req:{name:"load_req",structName:"glue_msg_load_req",className:"GlueMsgLoadReq",fields:[{type:"arr_str",name:"model_paths",isNullable:!1},{type:"str",name:"mmproj_path",isNullable:!0},{type:"bool",name:"n_ctx_auto",isNullable:!1},{type:"bool",name:"use_mmap",isNullable:!1},{type:"bool",name:"use_mlock",isNullable:!1},{type:"int",name:"n_gpu_layers",isNullable:!1},{type:"bool",name:"token_embd_on_gpu",isNullable:!0},{type:"int",name:"rpc_mem_max",isNullable:!0},{type:"int",name:"n_ctx",isNullable:!1},{type:"int",name:"n_threads",isNullable:!1},{type:"str",name:"model_alias",isNullable:!0},{type:"int",name:"log_level",isNullable:!0},{type:"bool",name:"embeddings",isNullable:!0},{type:"bool",name:"offload_kqv",isNullable:!0},{type:"int",name:"n_batch",isNullable:!0},{type:"int",name:"n_ubatch",isNullable:!0},{type:"int",name:"n_parallel",isNullable:!0},{type:"str",name:"pooling_type",isNullable:!0},{type:"str",name:"rope_scaling_type",isNullable:!0},{type:"float",name:"rope_freq_base",isNullable:!0},{type:"float",name:"rope_freq_scale",isNullable:!0},{type:"float",name:"yarn_ext_factor",isNullable:!0},{type:"float",name:"yarn_attn_factor",isNullable:!0},{type:"float",name:"yarn_beta_fast",isNullable:!0},{type:"float",name:"yarn_beta_slow",isNullable:!0},{type:"int",name:"yarn_orig_ctx",isNullable:!0},{type:"str",name:"cache_type_k",isNullable:!0},{type:"str",name:"cache_type_v",isNullable:!0},{type:"bool",name:"kv_unified",isNullable:!0},{type:"bool",name:"flash_attn",isNullable:!0},{type:"bool",name:"swa_full",isNullable:!0},{type:"int",name:"n_ctx_checkpoints",isNullable:!0},{type:"int",name:"checkpoint_min_step",isNullable:!0},{type:"str",name:"chat_template",isNullable:!0},{type:"bool",name:"jinja",isNullable:!0},{type:"arr_str",name:"default_template_kwargs_keys",isNullable:!0},{type:"arr_str",name:"default_template_kwargs_vals",isNullable:!0},{type:"bool",name:"reasoning",isNullable:!0},{type:"int",name:"image_min_tokens",isNullable:!0},{type:"int",name:"image_max_tokens",isNullable:!0},{type:"bool",name:"warmup",isNullable:!0},{type:"bool",name:"no_kv_offload",isNullable:!0},{type:"bool",name:"mmproj_offload",isNullable:!0},{type:"bool",name:"cont_batching",isNullable:!0},{type:"int",name:"n_keep",isNullable:!0},{type:"bool",name:"ctx_shift",isNullable:!0},{type:"bool",name:"cache_idle_slots",isNullable:!0},{type:"int",name:"n_cache_reuse",isNullable:!0},{type:"arr_str",name:"lora_paths",isNullable:!0},{type:"arr_float",name:"lora_scales",isNullable:!0},{type:"bool",name:"lora_init_without_apply",isNullable:!0},{type:"str",name:"spec_draft_model",isNullable:!0},{type:"int",name:"spec_draft_ngl",isNullable:!0},{type:"int",name:"spec_draft_n_max",isNullable:!0},{type:"int",name:"spec_draft_n_min",isNullable:!0},{type:"float",name:"spec_draft_p_min",isNullable:!0},{type:"int",name:"spec_draft_threads",isNullable:!0},{type:"int",name:"spec_draft_threads_batch",isNullable:!0},{type:"str",name:"spec_type",isNullable:!0},{type:"int",name:"spec_ngram_simple_size_n",isNullable:!0},{type:"int",name:"spec_ngram_simple_size_m",isNullable:!0},{type:"int",name:"spec_ngram_simple_min_hits",isNullable:!0},{type:"int",name:"spec_ngram_mod_n_min",isNullable:!0},{type:"int",name:"spec_ngram_mod_n_max",isNullable:!0},{type:"int",name:"spec_ngram_mod_n_match",isNullable:!0},{type:"arr_str",name:"kv_overrides_keys",isNullable:!0},{type:"arr_str",name:"kv_overrides_vals",isNullable:!0},{type:"int",name:"reasoning_budget_tokens",isNullable:!0},{type:"str",name:"reasoning_budget_message",isNullable:!0},{type:"str",name:"reasoning_format",isNullable:!0},{type:"bool",name:"skip_chat_parsing",isNullable:!0},{type:"bool",name:"prefill_assistant",isNullable:!0}]},load_res:{name:"load_res",structName:"glue_msg_load_res",className:"GlueMsgLoadRes",fields:[{type:"bool",name:"success",isNullable:!1},{type:"int",name:"n_rpc_workers",isNullable:!1},{type:"int",name:"n_ctx",isNullable:!1},{type:"int",name:"n_batch",isNullable:!1},{type:"int",name:"n_ubatch",isNullable:!1},{type:"int",name:"n_vocab",isNullable:!1},{type:"int",name:"n_ctx_train",isNullable:!1},{type:"int",name:"n_embd",isNullable:!1},{type:"int",name:"n_layer",isNullable:!1},{type:"arr_str",name:"metadata_key",isNullable:!1},{type:"arr_str",name:"metadata_val",isNullable:!1},{type:"int",name:"token_bos",isNullable:!1},{type:"int",name:"token_eos",isNullable:!1},{type:"int",name:"token_eot",isNullable:!1},{type:"arr_int",name:"list_tokens_eog",isNullable:!1},{type:"bool",name:"add_bos_token",isNullable:!1},{type:"bool",name:"add_eos_token",isNullable:!1},{type:"bool",name:"has_encoder",isNullable:!1},{type:"int",name:"token_decoder_start",isNullable:!1},{type:"str",name:"media_marker",isNullable:!1},{type:"bool",name:"has_image_input",isNullable:!1},{type:"bool",name:"has_audio_input",isNullable:!1},{type:"bool",name:"has_video_input",isNullable:!1},{type:"bool",name:"has_audio_output",isNullable:!1},{type:"bool",name:"has_chat",isNullable:!1},{type:"bool",name:"has_audio_stream",isNullable:!1},{type:"bool",name:"has_live_asr",isNullable:!1},{type:"bool",name:"has_audio_duplex",isNullable:!1},{type:"int",name:"audio_input_rate",isNullable:!1},{type:"int",name:"audio_output_rate",isNullable:!1},{type:"int",name:"audio_output_channels",isNullable:!1},{type:"arr_str",name:"audio_voices",isNullable:!1}]},cmpl_req:{name:"cmpl_req",structName:"glue_msg_completion_req",className:"GlueMsgCompletionReq",fields:[{type:"bool",name:"is_chat",isNullable:!1},{type:"bool",name:"is_asr",isNullable:!1},{type:"str",name:"data_json",isNullable:!1},{type:"arr_raw",name:"files",isNullable:!1}]},cmpl_res:{name:"cmpl_res",structName:"glue_msg_completion_res",className:"GlueMsgCompletionRes",fields:[{type:"bool",name:"success",isNullable:!1},{type:"int",name:"req_id",isNullable:!1}]},embd_req:{name:"embd_req",structName:"glue_msg_embedding_req",className:"GlueMsgEmbeddingReq",fields:[{type:"str",name:"data_json",isNullable:!1},{type:"arr_raw",name:"files",isNullable:!1}]},embd_res:{name:"embd_res",structName:"glue_msg_embedding_res",className:"GlueMsgEmbeddingRes",fields:[{type:"bool",name:"success",isNullable:!1},{type:"str",name:"message",isNullable:!1},{type:"int",name:"req_id",isNullable:!1}]},rrnk_req:{name:"rrnk_req",structName:"glue_msg_rerank_req",className:"GlueMsgRerankReq",fields:[{type:"str",name:"data_json",isNullable:!1}]},rrnk_res:{name:"rrnk_res",structName:"glue_msg_rerank_res",className:"GlueMsgRerankRes",fields:[{type:"bool",name:"success",isNullable:!1},{type:"int",name:"req_id",isNullable:!1}]},sys1_req:{name:"sys1_req",structName:"glue_msg_systemone_req",className:"GlueMsgSystemoneReq",fields:[{type:"str",name:"data_json",isNullable:!1}]},sys1_res:{name:"sys1_res",structName:"glue_msg_systemone_res",className:"GlueMsgSystemoneRes",fields:[{type:"bool",name:"success",isNullable:!1},{type:"int",name:"req_id",isNullable:!1}]},tts__req:{name:"tts__req",structName:"glue_msg_tts_req",className:"GlueMsgTtsReq",fields:[{type:"str",name:"data_json",isNullable:!1},{type:"arr_raw",name:"files",isNullable:!1}]},tts__res:{name:"tts__res",structName:"glue_msg_tts_res",className:"GlueMsgTtsRes",fields:[{type:"bool",name:"success",isNullable:!1},{type:"str",name:"message",isNullable:!1},{type:"int",name:"req_id",isNullable:!1}]},rtst_req:{name:"rtst_req",structName:"glue_msg_realtime_start_req",className:"GlueMsgRealtimeStartReq",fields:[{type:"str",name:"data_json",isNullable:!1}]},rtst_res:{name:"rtst_res",structName:"glue_msg_realtime_start_res",className:"GlueMsgRealtimeStartRes",fields:[{type:"bool",name:"success",isNullable:!1},{type:"str",name:"message",isNullable:!1},{type:"int",name:"req_id",isNullable:!1}]},rtsd_req:{name:"rtsd_req",structName:"glue_msg_realtime_send_req",className:"GlueMsgRealtimeSendReq",fields:[{type:"int",name:"req_id",isNullable:!1},{type:"str",name:"data_json",isNullable:!1}]},rtsd_res:{name:"rtsd_res",structName:"glue_msg_realtime_send_res",className:"GlueMsgRealtimeSendRes",fields:[{type:"bool",name:"success",isNullable:!1}]},gres_req:{name:"gres_req",structName:"glue_msg_get_result_req",className:"GlueMsgGetResultReq",fields:[{type:"int",name:"req_id",isNullable:!1}]},gres_res:{name:"gres_res",structName:"glue_msg_get_result_res",className:"GlueMsgGetResultRes",fields:[{type:"bool",name:"success",isNullable:!1},{type:"bool",name:"has_more",isNullable:!1},{type:"bool",name:"is_error",isNullable:!1},{type:"str",name:"data_json",isNullable:!1},{type:"raw",name:"data_raw",isNullable:!1}]},cncl_req:{name:"cncl_req",structName:"glue_msg_cancel_req",className:"GlueMsgCancelReq",fields:[{type:"int",name:"req_id",isNullable:!1}]},cncl_res:{name:"cncl_res",structName:"glue_msg_cancel_res",className:"GlueMsgCancelRes",fields:[{type:"bool",name:"success",isNullable:!1}]},slsv_req:{name:"slsv_req",structName:"glue_msg_slot_save_req",className:"GlueMsgSlotSaveReq",fields:[{type:"int",name:"id_slot",isNullable:!1}]},slsv_res:{name:"slsv_res",structName:"glue_msg_slot_save_res",className:"GlueMsgSlotSaveRes",fields:[{type:"bool",name:"success",isNullable:!1},{type:"str",name:"message",isNullable:!1},{type:"int",name:"n_tokens",isNullable:!1},{type:"raw",name:"data",isNullable:!1}]},slrs_req:{name:"slrs_req",structName:"glue_msg_slot_restore_req",className:"GlueMsgSlotRestoreReq",fields:[{type:"int",name:"id_slot",isNullable:!1},{type:"raw",name:"data",isNullable:!1}]},slrs_res:{name:"slrs_res",structName:"glue_msg_slot_restore_res",className:"GlueMsgSlotRestoreRes",fields:[{type:"bool",name:"success",isNullable:!1},{type:"str",name:"message",isNullable:!1},{type:"int",name:"n_tokens",isNullable:!1}]},tokn_req:{name:"tokn_req",structName:"glue_msg_tokenize_req",className:"GlueMsgTokenizeReq",fields:[{type:"str",name:"data_json",isNullable:!1}]},tokn_res:{name:"tokn_res",structName:"glue_msg_tokenize_res",className:"GlueMsgTokenizeRes",fields:[{type:"str",name:"data_json",isNullable:!1}]},dtkn_req:{name:"dtkn_req",structName:"glue_msg_detokenize_req",className:"GlueMsgDetokenizeReq",fields:[{type:"str",name:"data_json",isNullable:!1}]},dtkn_res:{name:"dtkn_res",structName:"glue_msg_detokenize_res",className:"GlueMsgDetokenizeRes",fields:[{type:"str",name:"data_json",isNullable:!1}]},tbop_req:{name:"tbop_req",structName:"glue_msg_test_backend_ops_req",className:"GlueMsgTestBackendOpsReq",fields:[{type:"arr_str",name:"args",isNullable:!1}]},tbop_res:{name:"tbop_res",structName:"glue_msg_test_backend_ops_res",className:"GlueMsgTestBackendOpsRes",fields:[{type:"int",name:"retcode",isNullable:!1},{type:"bool",name:"success",isNullable:!1}]}},re=new Uint8Array([71,76,85,69]),Re=0,zn=1,Bn=2,Gn=3,Hn=4,Jn=5,Yn=6,Kn=7,Vn=8,Qn=9,Xn=10,mn={str:Hn,int:Bn,float:Gn,bool:zn,raw:Jn,arr_str:Qn,arr_int:Kn,arr_float:Vn,arr_bool:Yn,arr_raw:Xn,null:Re};function Zn(n){let e=0;const t=new DataView(n.buffer),r=()=>{const p=t.getUint32(e,!0);return e+=4,p},s=()=>{const p=t.getInt32(e,!0);return e+=4,p},a=()=>{const p=t.getFloat32(e,!0);return e+=4,p},o=()=>r()!==0,i=p=>{const g=p??r(),A=new TextDecoder().decode(n.slice(e,e+g));return e+=g,A},l=()=>{const p=r(),g=n.slice(e,e+p);return e+=p,g},c=p=>{const g=r(),A=new Array(g);for(let k=0;k<g;k++)A[k]=p();return A},u=()=>null,y=p=>{switch(p.type){case"str":return i();case"int":return s();case"float":return a();case"bool":return o();case"raw":return l();case"arr_str":return c(i);case"arr_int":return c(s);case"arr_float":return c(a);case"arr_bool":return c(o);case"arr_raw":return c(l);case"null":return u()}},b=n[0]===re[0]&&n[1]===re[1]&&n[2]===re[2]&&n[3]===re[3];if(e+=4,!b)throw new Error("Invalid magic number");if(r()!==fn)throw new Error("Invalid version number");const f=i(8),N=hn[f];if(!N)throw new Error(`Unknown message name: ${f}`);const m={_name:f};for(const p of N.fields){const g=r();if(g===Re){if(!p.isNullable)throw new Error(`${f}: Expect field ${p.name} to be non-nullable`);m[p.name]=null;continue}if(g!==mn[p.type])throw new Error(`${f}: Expect field ${p.name} to have type ${p.type}`);m[p.name]=y(p)}return m}function et(n){const e=hn[n._name];if(!e)throw new Error(`Unknown message name: ${n._name}`);const t=[],r=h=>{const f=new ArrayBuffer(4);new DataView(f).setUint32(0,h,!0),t.push(new Uint8Array(f))},s=h=>{const f=new ArrayBuffer(4);new DataView(f).setInt32(0,h,!0),t.push(new Uint8Array(f))},a=h=>{const f=new ArrayBuffer(4);new DataView(f).setFloat32(0,h,!0),t.push(new Uint8Array(f))},o=h=>{r(h?1:0)},i=h=>{const f=new TextEncoder().encode(h);r(f.byteLength),t.push(f)},l=h=>{r(h.byteLength),t.push(h)},c=(h,f)=>{r(h.length);for(const N of h)f(N)};t.push(re),r(fn);{const h=new TextEncoder().encode(n._name);t.push(h)}for(const h of e.fields){const f=n[h.name];if(!h.isNullable&&f==null)throw new Error(`${n._name}: Expect field ${h.name} to be non-nullable`);if(f==null){r(Re);continue}switch(r(mn[h.type]),h.type){case"str":i(f);break;case"int":s(f);break;case"float":a(f);break;case"bool":o(f);break;case"raw":l(f);break;case"arr_str":c(f,i);break;case"arr_int":c(f,s);break;case"arr_float":c(f,a);break;case"arr_bool":c(f,o);break;case"arr_raw":c(f,l);break}}const u=t.reduce((h,f)=>h+f.byteLength,0),y=new Uint8Array(u);let b=0;for(const h of t)y.set(h,b),b+=h.byteLength;return y}new TextDecoder;var Pe=/-(\d{5})-of-(\d{5})\.gguf(?:\?.*)?$/,Ce=n=>{const e=n.match(Pe);return e?{baseURL:n.replace(Pe,""),current:parseInt(e[1]),total:parseInt(e[2])}:{baseURL:n,current:1,total:1}},nt=n=>{n.every(t=>!!t.name)&&n.length>1&&n.sort((r,s)=>{const a=Ce(r.name),o=Ce(s.name);return a.current-o.current})},tt=n=>new Promise(e=>setTimeout(e,n)),Te=n=>typeof document>"u"?new URL(n,self.location.href).href:new URL(n,document.baseURI).href,Ie=(n,e)=>Array(Math.max(e-String(n).length+1,0)).join("0")+n,he=n=>n.reduce((e,t)=>e+t,0),ue=n=>!!(n!=null&&n.startsWith),pn="mmproj.gguf",_n="draft.gguf",Ue=n=>d(void 0,null,function*(){let e;try{e=yield On(n)}catch{return{role:"model"}}if(e.arch==="clip")return{role:"mmproj"};if(e.type==="adapter")return{role:"lora"};if(e.arch==="dflash")return{role:"draft",spec_type:"draft-dflash"};if(e.arch==="eagle3")return{role:"draft",spec_type:"draft-eagle3"};if(e.splitCount<=1){const t=new Set,r=new Set;for(const s of e.tensorNames){const a=s.match(/^blk\.(\d+)\.(nextn\.)?/);a&&(t.add(a[1]),a[2]&&r.add(a[1]))}if(r.size>0&&[...t].every(s=>r.has(s)))return{role:"draft",spec_type:"draft-mtp"}}return{role:"model"}}),rt=(n,e,...t)=>d(void 0,[n,e,...t],function*(r,s,a=[]){const o=[];let i=null,l=null;const c=[...a],u=(m,p)=>{if(l)throw new Error("More than one speculative draft model is given");l={blob:m,spec_type:p}};if(s){const m=yield Ue(s);u(s,m.role==="draft"?m.spec_type:"draft-simple")}for(const m of r){const p=yield Ue(m);if(p.role==="mmproj"){if(i)throw new Error("More than one mmproj file is given");i=m}else p.role==="lora"?c.push(m):p.role==="draft"?u(m,p.spec_type):o.push(m)}if(o.length===0)throw new Error("No model file is given");o.length===1&&o.splice(0,1,...yield Wn(o[0])),nt(o);const y=o.map((m,p)=>({blob:m,name:`model-${Ie(p+1,5)}-of-${Ie(o.length,5)}.gguf`})),b=i?{blob:i,name:pn}:null,h=l,f=h?{blob:h.blob,name:_n,spec_type:h.spec_type}:null,N=c.map((m,p)=>({blob:m,name:`lora-${p+1}.gguf`}));return{llm:y,mmproj:b,draft:f,loras:N,all:[...y,...b?[b]:[],...f?[{blob:f.blob,name:f.name}]:[],...N]}}),Fe=()=>(n=>d(void 0,null,function*(){try{return typeof MessageChannel<"u"&&new MessageChannel().port1.postMessage(new SharedArrayBuffer(1)),WebAssembly.validate(n)}catch{return!1}}))(new Uint8Array([0,97,115,109,1,0,0,0,1,4,1,96,0,0,3,2,1,0,5,4,1,3,1,1,10,11,1,9,0,65,0,254,16,2,0,26,11])),st=()=>d(void 0,null,function*(){return WebAssembly.validate(new Uint8Array([0,97,115,109,1,0,0,0,1,4,1,96,0,0,3,2,1,0,10,8,1,6,0,6,64,25,11,11]))}),at=()=>d(void 0,null,function*(){return WebAssembly.validate(new Uint8Array([0,97,115,109,1,0,0,0,1,5,1,96,0,1,123,3,2,1,0,10,10,1,8,0,65,0,253,15,253,98,11]))}),de=()=>!!WebAssembly.Suspending,qe=()=>!!navigator.gpu,gn=()=>WebAssembly.validate(new Uint8Array([0,97,115,109,1,0,0,0,1,5,1,96,0,1,123,3,2,1,0,10,15,1,13,0,65,0,253,15,65,0,253,15,253,128,2,11])),ot=()=>d(void 0,null,function*(){if(!(yield st()))throw new Error("WebAssembly runtime does not support exception handling");if(!(yield at()))throw new Error("WebAssembly runtime does not support SIMD")}),me=()=>!!navigator.userAgent.match(/Firefox\/([0-9\.]+)(?:\s|$)/),it=/^.*\.gguf(?:\?.*)?$/,lt=n=>it.test(n),yn=()=>!!navigator.userAgent.match(/Version\/([0-9\._]+).*Mobile.*Safari.*/),wn=n=>{const e=URL.createObjectURL(ue(n)?new Blob([n],{type:"text/javascript"}):n);return new Worker(e,{type:"module"})},ct=n=>(...e)=>{let t=[],r,s;return t.push(new Promise((a,o)=>{r=a,s=o})),n(...e,(a,o,i)=>{if(i){s(i);return}r([a,o]),t.push(new Promise((l,c)=>{r=l,s=c}))}),function(){return xe(this,null,function*(){let a;for(let o=0,i=!1;!i;o++)[a,i]=yield new V(t[o]),delete t[o],a!==void 0&&(yield a)})}()},le=n=>de()||n,dt=()=>!de()||!gn(),Le=16,je={autoMinSize:2.5*1024*1024*1024,mainMemMax:3584},pe="b12637-0b51bb2",ut=`// Start the main llama.cpp
let wllamaMalloc;
let wllamaStart;
let wllamaAction;
let wllamaExit;
let wllamaDebug;
let wllamaRpcServe;

let Module = null;
let lastStack = '';
let isAborted = false;
let hasMultithread = false;

//////////////////////////////////////////////////////////////
// UTILS
//////////////////////////////////////////////////////////////

// send message back to main thread
const msg = (data, transfer) => postMessage(data, transfer);

// Convert CPP log into JS log
const cppLogToJSLog = (line) => {
  const matched = line.match(/@@(DEBUG|INFO|WARN|ERROR)@@(.*)/);
  return !!matched
    ? {
        level: (matched[1] === 'INFO' ? 'debug' : matched[1]).toLowerCase(),
        text: matched[2],
      }
    : { level: 'log', text: line };
};

const getHeapU8 = () => {
  const buffer = Module.wasmMemory.buffer;
  return new Uint8Array(buffer);
};

// Get module config that forwards stdout/err to main thread
const getWModuleConfig = (_argMainScriptBlob, wasmModule) => {
  var pathConfig = RUN_OPTIONS.pathConfig;
  var pthreadPoolSize = RUN_OPTIONS.nbThread;
  var argMainScriptBlob = _argMainScriptBlob;

  hasMultithread = pthreadPoolSize > 1;

  msg({
    verb: 'console.debug',
    args: [
      \`Multithread enabled: \${hasMultithread}, pthreadPoolSize: \${pthreadPoolSize}\`,
    ],
  });

  if (!pathConfig['wllama.wasm']) {
    throw new Error('"wllama.wasm" is missing in pathConfig');
  }
  return {
    noInitialRun: true,
    // wasm is compiled by main thread; onSuccess needs the module to share it with pthreads
    instantiateWasm: function (imports, onSuccess) {
      WebAssembly.instantiate(wasmModule, imports)
        .then((instance) => onSuccess(instance, wasmModule))
        .catch(handleError);
      return {};
    },
    print: function (text) {
      if (arguments.length > 1)
        text = Array.prototype.slice.call(arguments).join(' ');
      msg({ verb: 'console.log', args: [text] });
    },
    printErr: function (text) {
      if (arguments.length > 1)
        text = Array.prototype.slice.call(arguments).join(' ');
      if (text.startsWith('@@STACK@@')) {
        lastStack = text.slice('@@STACK@@'.length);
        return;
      }
      const logLine = cppLogToJSLog(text);
      msg({ verb: 'console.' + logLine.level, args: [logLine.text] });
    },
    locateFile: function (filename, basePath) {
      const p = pathConfig[filename];
      const truncate = (str) =>
        str.length > 128 ? \`\${str.substr(0, 128)}...\` : str;
      if (filename.match(/wllama\\.worker\\.js/)) {
        msg({
          verb: 'console.error',
          args: [
            '"wllama.worker.js" is removed from v2.2.1. Hint: make sure to clear browser\\'s cache.',
          ],
        });
      } else {
        msg({
          verb: 'console.debug',
          args: [\`Loading "\${filename}" from "\${truncate(p)}"\`],
        });
        return p;
      }
    },
    mainScriptUrlOrBlob: hasMultithread
      ? argMainScriptBlob
      : 'throw new Error("Multithreading is not enabled")',
    pthreadPoolSize: hasMultithread ? pthreadPoolSize : 0,
    wasmMemory: hasMultithread ? getWasmMemory() : null,
    onAbort: function (reason) {
      isAborted = true;
      rpcFailAll();
      // the reason can be an Error (for example a failed wasm instantiate)
      const message = reason?.message ?? String(reason);
      msg({ verb: 'signal.abort', args: ['abort', message, lastStack, null] });
    },
    onExit: function (code) {
      isAborted = true;
      const callstack = new Error().stack.toString();
      msg({
        verb: 'signal.abort',
        args: ['abort', 'exit(' + code + ')', callstack, null],
      });
    },
  };
};

// Get the memory to be used by wasm. (Only used in multi-thread mode)
// Because we have a weird OOM issue on iOS, we need to try some values
// See: https://github.com/emscripten-core/emscripten/issues/19144
//      https://github.com/godotengine/godot/issues/70621
const getWasmMemory = () => {
  let minBytes = 128 * 1024 * 1024;
  let maxBytes = 4096 * 1024 * 1024;
  let stepBytes = 128 * 1024 * 1024;
  while (maxBytes > minBytes) {
    try {
      const wasmMemory = new WebAssembly.Memory({
        initial: minBytes / 65536,
        maximum: maxBytes / 65536,
        shared: true,
      });
      return wasmMemory;
    } catch (e) {
      maxBytes -= stepBytes;
      continue; // retry
    }
  }
  throw new Error('Cannot allocate WebAssembly.Memory');
};

//////////////////////////////////////////////////////////////
// HEAPFS PATCH
//////////////////////////////////////////////////////////////

/**
 * By default, emscripten uses memfs. The way it works is by
 * allocating new Uint8Array in javascript heap. This is not good
 * because it requires files to be copied to wasm heap each time
 * a file is read.
 *
 * HeapFS is an alternative, which resolves this problem by
 * allocating space for file directly inside wasm heap. This
 * allows us to mmap without doing any copy.
 *
 * For llama.cpp, this is great because we use MAP_SHARED
 *
 * Ref: https://github.com/ngxson/wllama/pull/39
 * Ref: https://github.com/emscripten-core/emscripten/blob/main/src/library_memfs.js
 */

const fsNameToFile = {}; // map Name => File
const fsIdToFile = {}; // map ID => File
let currFileId = 0;

// Patch and redirect memfs calls to wllama
const patchHeapFS = () => {
  const m = Module;
  // save functions
  m.MEMFS.stream_ops._read = m.MEMFS.stream_ops.read;
  m.MEMFS.stream_ops._write = m.MEMFS.stream_ops.write;
  m.MEMFS.stream_ops._llseek = m.MEMFS.stream_ops.llseek;
  m.MEMFS.stream_ops._allocate = m.MEMFS.stream_ops.allocate;
  m.MEMFS.stream_ops._mmap = m.MEMFS.stream_ops.mmap;
  m.MEMFS.stream_ops._msync = m.MEMFS.stream_ops.msync;

  const patchStream = (stream) => {
    const name = stream.node.name;
    if (fsNameToFile[name]) {
      const f = fsNameToFile[name];
      const ptr = Number(f.ptr);
      stream.node.contents = getHeapU8().subarray(ptr, ptr + f.size);
      stream.node.usedBytes = f.size;
    }
  };

  // replace "read" functions
  m.MEMFS.stream_ops.read = function (
    stream,
    buffer,
    offset,
    length,
    position
  ) {
    patchStream(stream);
    return m.MEMFS.stream_ops._read(stream, buffer, offset, length, position);
  };
  m.MEMFS.ops_table.file.stream.read = m.MEMFS.stream_ops.read;

  // replace "llseek" functions
  m.MEMFS.stream_ops.llseek = function (stream, offset, whence) {
    patchStream(stream);
    return m.MEMFS.stream_ops._llseek(stream, offset, whence);
  };
  m.MEMFS.ops_table.file.stream.llseek = m.MEMFS.stream_ops.llseek;

  // replace "mmap" functions
  m.MEMFS.stream_ops.mmap = function (stream, length, position, prot, flags) {
    patchStream(stream);
    const name = stream.node.name;
    if (fsNameToFile[name]) {
      const f = fsNameToFile[name];
      const mmapPtr = f.ptr + position;
      return {
        ptr: mmapPtr,
        allocated: false,
      };
    } else {
      return m.MEMFS.stream_ops._mmap(stream, length, position, prot, flags);
    }
  };
  m.MEMFS.ops_table.file.stream.mmap = m.MEMFS.stream_ops.mmap;

  // mount FS
  m.FS.mkdir('/models');
  m.FS.mount(m.MEMFS, { root: '.' }, '/models');
};

// Allocate a new file in wllama heapfs, returns file ID
const heapfsAlloc = (name, size, allocBuffer) => {
  if (size < 1) {
    throw new Error('File size must be bigger than 0');
  }
  const m = Module;
  // >>> 0: a wasm32 pointer above 2GB arrives as a negative number
  const ptr = allocBuffer ? m.mmapAlloc(size) >>> 0 : 0;
  const file = {
    ptr: ptr,
    size: size,
    id: currFileId++,
  };
  fsIdToFile[file.id] = file;
  fsNameToFile[name] = file;
  return file.id;
};

// Add new file to wllama heapfs, return number of written bytes
const heapfsWrite = (id, buffer, offset) => {
  if (fsIdToFile[id]) {
    const { ptr, size } = fsIdToFile[id];
    const afterWriteByte = offset + buffer.byteLength;
    if (afterWriteByte > size) {
      throw new Error(
        \`File ID \${id} write out of bound, afterWriteByte = \${afterWriteByte} while size = \${size}\`
      );
    }
    getHeapU8().set(buffer, Number(ptr) + offset);
    return buffer.byteLength;
  } else {
    throw new Error(\`File ID \${id} not found in heapfs\`);
  }
};

//////////////////////////////////////////////////////////////
// ASYNC FILE READ
//////////////////////////////////////////////////////////////

let isAwaitReading = false;
let pendingReadPromise = null;
let pendingReadResolve = null;
let pendingReadReject = null;

const _stripModelsPrefix = (path) => path.replace(/^\\/?models\\//, '');

// reads are split in chunks of READ_CHUNK at most (postMessage cannot send an ArrayBuffer bigger than 2GB).
// Each chunk is a new ArrayBuffer, garbage once copied to the heap: small chunks keep that garbage small while loading.
// llama.cpp uploads the weights to the GPU and to rpc workers in reads of 1MB, one round trip to the main thread each,
// so sequential reads get a read-ahead that grows (8 times the read, then 4 times more each time) up to READ_CHUNK; other reads (small tensors, the loader jumps between them) get only what they ask for
const READ_CHUNK = 32 * 1024 * 1024;
let readAhead = null; // { name, offset, bytes }: the rest of the last chunk
let seqName = null; // the next sequential read is name at seqNext
let seqNext = -1;
let seqWindow = 0;

// Files of the OPFS cache are read with a sync access handle, straight into the heap: no Blob, no round trip to the main thread
// (12-25x faster on Android). It is opened when needed and closed after each wasm call, so the cache can change the file in between
const opfsFiles = {}; // name -> { path (in OPFS), size, access, failed }

// returns the number of bytes read, or -1 to read the Blob instead
const opfsRead = async (name, offset, req_size, out_ptr) => {
  const f = opfsFiles[name];
  if (!f || f.failed) return -1;
  try {
    if (!f.access) {
      let dir = await navigator.storage.getDirectory();
      for (const d of f.path.slice(0, -1))
        dir = await dir.getDirectoryHandle(d);
      const handle = await dir.getFileHandle(f.path[f.path.length - 1]);
      f.access = await handle.createSyncAccessHandle({ mode: 'read-only' });
      if (f.access.getSize() !== f.size) {
        throw new Error('the file in the cache changed');
      }
      if (!f.used) {
        f.used = true;
        msg({
          verb: 'console.debug',
          args: [\`Reading \${name} with an OPFS sync access handle\`],
        });
      }
    }
    return f.access.read(getHeapU8().subarray(out_ptr, out_ptr + req_size), {
      at: offset,
    });
  } catch (err) {
    // for example: another tab has the file open, or the browser does not have sync access handles
    f.failed = true;
    msg({
      verb: 'console.warn',
      args: [
        \`Cannot read \${name} with an OPFS sync access handle, reading the Blob instead: \${err}\`,
      ],
    });
    return -1;
  }
};

const opfsCloseAll = () => {
  for (const f of Object.values(opfsFiles)) {
    if (f.access) {
      try {
        f.access.close();
      } catch {}
      f.access = null;
    }
  }
};

// Called from EM_ASYNC_JS stub in cpp/wllama-patch.cpp (path is already a JS string)
const _wllama_js_file_read = async (path, offset, req_size, out_ptr) => {
  const name = _stripModelsPrefix(path);
  const n = await opfsRead(name, offset, req_size, out_ptr);
  if (n >= 0) return n;
  let total = 0;
  while (total < req_size) {
    const pos = offset + total;
    const left = req_size - total;
    const ra = readAhead;
    if (
      ra &&
      ra.name === name &&
      pos >= ra.offset &&
      pos < ra.offset + ra.bytes.length
    ) {
      const start = pos - ra.offset;
      const n = Math.min(left, ra.bytes.length - start);
      getHeapU8().set(ra.bytes.subarray(start, start + n), out_ptr + total);
      total += n;
      seqName = name;
      seqNext = pos + n;
      continue;
    }
    const sequential = name === seqName && pos === seqNext;
    seqWindow = sequential ? Math.max(seqWindow * 4, left * 8) : 0;
    const size = Math.min(READ_CHUNK, Math.max(left, seqWindow));
    const bytes = await readFileBytes(name, pos, size);
    const n = Math.min(left, bytes.length);
    getHeapU8().set(bytes.subarray(0, n), out_ptr + total);
    total += n;
    readAhead = bytes.length > n ? { name, offset: pos, bytes } : null;
    seqName = name;
    seqNext = pos + n;
    if (n < left && bytes.length < size) break; // end of file
  }
  return total;
};

const readFileBytes = async (name, offset, req_size) => {
  pendingReadPromise = new Promise((res, rej) => {
    pendingReadResolve = res;
    pendingReadReject = rej;
  });
  isAwaitReading = true;

  postMessage({ verb: 'fs.read_req', args: [name, offset, req_size] });

  let data;
  try {
    data = await pendingReadPromise;
  } finally {
    isAwaitReading = false;
    pendingReadPromise = null; // do not keep the read buffer alive
    pendingReadResolve = null;
    pendingReadReject = null;
  }
  return new Uint8Array(data);
};

//////////////////////////////////////////////////////////////
// MAIN CODE
//////////////////////////////////////////////////////////////

const callWrapper = (name, ret, args, isAsync) => {
  const fn = Module.cwrap(
    name,
    ret,
    args,
    isAsync ? { async: true } : undefined
  );
  return async (action, req) => {
    // console.log(\`Calling \${name} with action:\`, action, 'and req:', req);
    let result;
    try {
      if (args.length === 2) {
        result = isAsync ? await fn(action, req) : fn(action, req);
      } else {
        result = fn();
      }
    } catch (ex) {
      console.error(ex);
      throw ex;
    }
    return result;
  };
};

// re-entering the wasm while a call is suspended (JSPI / asyncify) corrupts its state, so only one call runs at a time and the rest wait in the queue
let wasmCallBusy = false;
const wasmCallQueue = [];

const runWasmCall = async (callbackId, fn) => {
  if (isAborted) {
    // the wasm is dead, fail fast instead of calling into it
    msg({ callbackId, err: 'wllama has crashed, please reload the module' });
    return;
  }
  if (wasmCallBusy) {
    wasmCallQueue.push({ callbackId, fn });
    return;
  }
  wasmCallBusy = true;
  try {
    await fn();
  } finally {
    opfsCloseAll();
    wasmCallBusy = false;
    if (isAborted) {
      // do not touch the wasm again after it aborted; the main thread already rejected the queued tasks
      wasmCallQueue.length = 0;
    } else {
      const next = wasmCallQueue.shift();
      if (next) runWasmCall(next.callbackId, next.fn);
    }
  }
};

const runAction = async (data) => {
  const { args, callbackId } = data;
  const argAction = args[0];
  const argEncodedMsg = args[1];
  try {
    // >>> 0: a wasm32 pointer above 2GB arrives as a negative number
    const inputPtr = (await wllamaMalloc(argEncodedMsg.byteLength, 0)) >>> 0;
    // copy data to wasm heap
    const inputBuffer = new Uint8Array(
      getHeapU8().buffer,
      Number(inputPtr),
      argEncodedMsg.byteLength
    );
    inputBuffer.set(argEncodedMsg, 0);
    const outputPtr = (await wllamaAction(argAction, inputPtr)) >>> 0;
    if (!Number(outputPtr)) {
      msg({
        callbackId,
        err: \`Action "\${argAction}" failed, see the native log\`,
      });
      return;
    }
    // length of output buffer is written at the first 4 bytes of input buffer
    const outputLen = new Uint32Array(
      getHeapU8().buffer,
      Number(inputPtr),
      1
    )[0];
    // copy the output buffer to JS heap
    const outputBuffer = new Uint8Array(outputLen);
    const outputSrcView = new Uint8Array(
      getHeapU8().buffer,
      Number(outputPtr),
      outputLen
    );
    outputBuffer.set(outputSrcView, 0); // copy it
    msg({ callbackId, result: outputBuffer }, [outputBuffer.buffer]);
  } catch (err) {
    handleError(err);
  }
};

function handleError(err) {
  // If WASM already aborted, onAbort already sent signal.abort; skip to avoid
  // re-reporting the resulting WebAssembly.RuntimeError as a JS exception.
  if (isAborted) return;

  const message = err ? err.message || String(err) : 'Unknown error';
  const stack = err ? err.stack || String(err) : '';
  msg({
    verb: 'signal.abort',
    args: ['exception', message, stack, err],
  });
}

onmessage = async (e) => {
  if (!e.data) return;
  const { verb, args, callbackId } = e.data;

  // fs.read_res arrives while wasm is JSPI-suspended; resolve the pending promise.
  if (verb === 'fs.read_res') {
    if (pendingReadResolve) {
      pendingReadResolve(args[0]);
    }
    return;
  }

  // Guard: while awaiting a file read, reject any other incoming task.
  if (isAwaitReading) {
    if (callbackId) {
      msg({
        callbackId,
        err: 'Worker is suspended waiting for file data (JSPI)',
      });
    }
    return;
  }

  if (!callbackId) {
    msg({ verb: 'console.error', args: ['callbackId is required', e.data] });
    return;
  }

  if (verb === 'module.init') {
    const argMainScriptBlob = args[0];
    const argUseAsyncFile = args[1];
    const argWasmModule = args[2];
    const argRpc = args[3]; // { env, channels } of the rpc workers
    try {
      Module = getWModuleConfig(argMainScriptBlob, argWasmModule);
      if (argRpc) {
        rpcSetChannels(argRpc.channels);
        // ggml-rpc does its I/O in a thread per server: send the channels to the pthread workers, and add one thread per server (the exception to the pool size rule, see README-dev.md)
        const BaseWorker = self.Worker;
        self.Worker = class extends BaseWorker {
          constructor(...a) {
            super(...a);
            this.postMessage({ cmd: 'wllamaRpc', channels: argRpc.channels });
          }
        };
        if (Module.pthreadPoolSize) {
          Module.pthreadPoolSize += argRpc.channels.length;
        }
      }
      Module.preRun = () => {
        if (argUseAsyncFile) {
          Module.ENV['USE_ASYNC_FILE'] = '1';
        }
        Object.assign(Module.ENV, argRpc?.env ?? {});
      };
      Module.onRuntimeInitialized = () => {
        // async call once module is ready
        // init FS
        patchHeapFS();
        // init cwrap
        const pointer = 'number';
        // TODO: note sure why emscripten cannot bind if there is only 1 argument
        wllamaMalloc = callWrapper('wllama_malloc', pointer, [
          'number',
          pointer,
        ]);
        wllamaStart = callWrapper('wllama_start', 'string', [], true);
        wllamaAction = callWrapper(
          'wllama_action',
          pointer,
          ['string', pointer],
          true
        );
        wllamaExit = callWrapper('wllama_exit', 'string', []);
        wllamaDebug = callWrapper('wllama_debug', 'string', []);
        wllamaRpcServe = Module.cwrap(
          'wllama_rpc_serve',
          null,
          ['number', 'number'],
          { async: true }
        );
        msg({ callbackId, result: null });
      };
      wModuleInit();
    } catch (err) {
      handleError(err);
    }
    return;
  }

  if (verb === 'fs.alloc') {
    const argFilename = args[0];
    const argSize = args[1];
    const argAllocBuffer = args[2];
    if (args[3]) {
      opfsFiles[argFilename] = {
        path: args[3],
        size: argSize,
        access: null,
        failed: false,
      };
    }
    try {
      // create blank file
      const emptyBuffer = new ArrayBuffer(0);
      Module['FS_createDataFile'](
        '/models',
        argFilename,
        emptyBuffer,
        true,
        true,
        true
      );
      // alloc data on heap
      const fileId = heapfsAlloc(argFilename, argSize, argAllocBuffer);
      msg({ callbackId, result: { fileId } });
    } catch (err) {
      handleError(err);
    }
    return;
  }

  if (verb === 'fs.write') {
    const argFileId = args[0];
    const argBuffer = args[1];
    const argOffset = args[2];
    try {
      const writtenBytes = heapfsWrite(argFileId, argBuffer, argOffset);
      msg({ callbackId, result: { writtenBytes } });
    } catch (err) {
      handleError(err);
    }
    return;
  }

  // rpc worker: serve the CPU backend to the main wasm, this call never returns
  if (verb === 'rpc.serve') {
    const [port, nThreads] = args;
    msg({ callbackId, result: null });
    wllamaRpcServe(port, nThreads).catch((err) => {
      rpcFailAll();
      handleError(err);
    });
    return;
  }

  if (verb === 'wllama.start') {
    await runWasmCall(callbackId, async () => {
      try {
        const result = await wllamaStart();
        msg({ callbackId, result });
      } catch (err) {
        handleError(err);
      }
    });
    return;
  }

  if (verb === 'wllama.action') {
    await runWasmCall(callbackId, () => runAction(e.data));
    return;
  }

  if (verb === 'wllama.exit') {
    await runWasmCall(callbackId, async () => {
      try {
        const result = await wllamaExit();
        msg({ callbackId, result });
      } catch (err) {
        handleError(err);
      }
    });
    return;
  }

  if (verb === 'wllama.debug') {
    await runWasmCall(callbackId, async () => {
      try {
        const result = await wllamaDebug();
        msg({ callbackId, result });
      } catch (err) {
        handleError(err);
      }
    });
    return;
  }
};
`,ft=`let accessHandle;
let fileHandler;
let writePos = 0;
let abortController = new AbortController();

// keep the first \`offset\` bytes, the next writes go after them
async function openFile(filename, offset = 0) {
  const opfsRoot = await navigator.storage.getDirectory();
  const cacheDir = await opfsRoot.getDirectoryHandle('cache', { create: true });
  fileHandler = await cacheDir.getFileHandle(filename, { create: true });
  accessHandle = await fileHandler.createSyncAccessHandle();
  accessHandle.truncate(offset);
  writePos = offset;
}

async function writeFile(buf) {
  await writeFileAt(buf, writePos);
  writePos += buf.byteLength;
}

async function writeFileAt(buf, pos) {
  let n;
  try {
    n = accessHandle.write(buf, { at: pos });
  } catch (e) {
    // iOS Safari can close the handle in the middle of a download, open a new one and try once more
    if (e?.name !== 'InvalidStateError') throw e;
    accessHandle = await fileHandler.createSyncAccessHandle();
    n = accessHandle.write(buf, { at: pos });
  }
  // Chrome stops a file at 2000MB in an incognito window, the write returns a wrong count instead of throwing
  if (n !== buf.byteLength) {
    throw new DOMException(
      \`Cannot write past \${pos} bytes, the storage is full\`,
      'QuotaExceededError'
    );
  }
}

async function closeFile() {
  accessHandle.flush();
  accessHandle.close();
}

async function writeTextFile(filename, str) {
  await openFile(filename);
  await writeFile(new TextEncoder().encode(str));
  await closeFile();
}

const throttled = (func, delay) => {
  let lastRun = 0;
  return (...args) => {
    const now = Date.now();
    if (now - lastRun > delay) {
      lastRun = now;
      func.apply(null, args);
    }
  };
};

const assertNonNull = (val) => {
  if (val === null || val === undefined) {
    throw new Error('OPFS Worker: Assertion failed');
  }
};

// respond to main thread
const resOK = () => postMessage({ ok: true });
const resProgress = (loaded, total) =>
  postMessage({ progress: { loaded, total } });
const resErr = (err) => postMessage({ err });

onmessage = async (e) => {
  try {
    if (!e.data) return;

    /**
     * @param {Object} e.data
     *
     * Fine-control FS actions:
     * - { action: 'open', filename: 'string', offset: number }
     * - { action: 'write', buf: ArrayBuffer }
     * - { action: 'close' }
     *
     * Simple write API:
     * - { action: 'write-simple', filename: 'string', buf: ArrayBuffer }
     *
     * Download API:
     * - { action: 'download', url: 'string', filename: 'string', options: Object, metadataFileName: 'string' }
     * - { action: 'download-abort' }
     */
    const {
      action,
      filename,
      buf,
      url,
      options,
      metadataFileName,
      metadataAdditional,
    } = e.data;

    if (action === 'open') {
      assertNonNull(filename);
      await openFile(filename, e.data.offset ?? 0);
      return resOK();
    } else if (action === 'write') {
      assertNonNull(buf);
      await writeFile(buf);
      return resOK();
    } else if (action === 'write-at') {
      assertNonNull(buf);
      await writeFileAt(buf, e.data.pos);
      return resOK();
    } else if (action === 'close') {
      await closeFile();
      return resOK();
    } else if (action === 'write-simple') {
      assertNonNull(filename);
      assertNonNull(buf);
      await openFile(filename);
      await writeFile(buf);
      await closeFile();
      return resOK();
    } else if (action === 'download') {
      assertNonNull(url);
      assertNonNull(filename);
      assertNonNull(metadataFileName);
      assertNonNull(options);
      assertNonNull(options.aborted);
      abortController = new AbortController();
      if (options.aborted) abortController.abort();
      const response = await fetch(url, {
        ...options,
        signal: abortController.signal,
      });
      const contentLength = response.headers.get('content-length');
      const etag = (response.headers.get('etag') || '').replace(
        /[^A-Za-z0-9]/g,
        ''
      );
      const total = parseInt(contentLength, 10);
      const reader = response.body.getReader();
      await openFile(filename);
      let loaded = 0;
      const throttledProgress = throttled(resProgress, 100);
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        loaded += value.byteLength;
        await writeFile(value);
        throttledProgress(loaded, total);
      }
      resProgress(total, total); // 100% done
      await closeFile();
      // make sure this is in-sync with CacheEntryMetadata
      await writeTextFile(
        metadataFileName,
        JSON.stringify({
          originalURL: url,
          originalSize: total,
          etag,
          ...metadataAdditional,
        })
      );
      return resOK();
    } else if (action === 'download-abort') {
      if (abortController) {
        abortController.abort();
      }
      return;
    }

    throw new Error('OPFS Worker: Invalid action', e.data);
  } catch (err) {
    return resErr(err);
  }
};
`,ht=`// Firefox resolves WebGPU promises (onSubmittedWorkDone, mapAsync) only on a 100 ms timer: https://bugzilla.mozilla.org/show_bug.cgi?id=1870699
// A read back of a WebGPU canvas makes Firefox poll the device at once, and the poll also resolves our pending promises.
// So after each wait starts, we draw a 1x1 WebGPU canvas into a 2D canvas. See "Patches" in README-dev.md
(() => {
  if (
    typeof GPUAdapter === 'undefined' ||
    !/Firefox\\//.test(navigator.userAgent)
  ) {
    return;
  }

  let device = null;
  let gpuCanvas = null;
  let gpuCtx = null;
  let ctx2d = null;

  const requestDevice = GPUAdapter.prototype.requestDevice;
  GPUAdapter.prototype.requestDevice = async function (...args) {
    device = await requestDevice.apply(this, args);
    return device;
  };

  const poll = () => {
    if (!device) {
      return;
    }
    try {
      if (!gpuCanvas) {
        gpuCanvas = new OffscreenCanvas(1, 1);
        gpuCtx = gpuCanvas.getContext('webgpu');
        gpuCtx.configure({
          device,
          format: navigator.gpu.getPreferredCanvasFormat(),
          alphaMode: 'opaque',
        });
        ctx2d = new OffscreenCanvas(1, 1).getContext('2d');
      }
      // without new work on the canvas, Firefox gives the last frame and does not poll
      const encoder = device.createCommandEncoder();
      encoder
        .beginRenderPass({
          colorAttachments: [
            {
              view: gpuCtx.getCurrentTexture().createView(),
              loadOp: 'clear',
              storeOp: 'store',
            },
          ],
        })
        .end();
      device.queue.submit([encoder.finish()]);
      ctx2d.drawImage(gpuCanvas, 0, 0);
    } catch (e) {
      // stop polling, the waits use the 100 ms timer again
      console.warn('wllama: WebGPU poll patch disabled:', e);
      device = null;
    }
  };

  const onSubmittedWorkDone = GPUQueue.prototype.onSubmittedWorkDone;
  GPUQueue.prototype.onSubmittedWorkDone = function (...args) {
    const promise = onSubmittedWorkDone.apply(this, args);
    poll();
    return promise;
  };

  const mapAsync = GPUBuffer.prototype.mapAsync;
  GPUBuffer.prototype.mapAsync = function (...args) {
    const promise = mapAsync.apply(this, args);
    poll();
    return promise;
  };
})();
`,Oe=`// transport for ggml-rpc between wasm instances, see cpp/wllama-rpc-transport.cpp
// this code runs in the main worker and in the pthread workers: on the client, ggml-rpc does its I/O in its own thread

// a channel links the client wasm to one server wasm, see cpp/wllama-rpc-transport.cpp
// int32 header: connection id, closed connection id, head and tail of the client->server and server->client rings,
// accepted connection id, and a flag set when the server is gone
const RPC_CONN = 0;
const RPC_CLOSED = 1;
const RPC_RING_IDX = [2, 3, 4, 5];
const RPC_ACCEPTED = 6;
const RPC_FAILED = 7;
const RPC_HEADER_BYTES = 64;
const RPC_WAIT_MS = 100;
const rpcChannels = {}; // port -> channel

// main worker: Module.wasmMemory; pthread worker: the emscripten global wasmMemory
const rpcHeapU8 = () =>
  new Uint8Array(
    (typeof wasmMemory !== 'undefined' ? wasmMemory : Module.wasmMemory).buffer
  );

const rpcSetChannels = (channels) => {
  for (const { port, sab, role } of channels) {
    const cap = (sab.byteLength - RPC_HEADER_BYTES) / 2; // power of 2
    const c2s = {
      head: 2,
      tail: 3,
      data: new Uint8Array(sab, RPC_HEADER_BYTES, cap),
    };
    const s2c = {
      head: 4,
      tail: 5,
      data: new Uint8Array(sab, RPC_HEADER_BYTES + cap, cap),
    };
    rpcChannels[port] = {
      hdr: new Int32Array(sab, 0, RPC_HEADER_BYTES / 4),
      cap,
      tx: role === 'client' ? c2s : s2c,
      rx: role === 'client' ? s2c : c2s,
      served: 0,
    };
  }
};

const rpcIsOpen = (ch, conn) =>
  Atomics.load(ch.hdr, RPC_CONN) === conn &&
  Atomics.load(ch.hdr, RPC_CLOSED) !== conn &&
  Atomics.load(ch.hdr, RPC_FAILED) === 0;

const rpcWakeAll = (hdr) => {
  for (const i of [RPC_CONN, ...RPC_RING_IDX, RPC_ACCEPTED]) {
    Atomics.notify(hdr, i);
  }
};

const _wllama_rpc_has = (port) => (rpcChannels[port] ? 1 : 0);

// server: wait for the next connection from the client
// the previous connection is done here, so the rings are reset here and not by the client:
// otherwise the server could still read the new connection's data for the previous one
const _wllama_rpc_accept = (port) => {
  const ch = rpcChannels[port];
  if (!ch) return 0;
  while (true) {
    const conn = Atomics.load(ch.hdr, RPC_CONN);
    if (conn > ch.served) {
      ch.served = conn;
      for (const i of RPC_RING_IDX) Atomics.store(ch.hdr, i, 0);
      Atomics.store(ch.hdr, RPC_ACCEPTED, conn);
      Atomics.notify(ch.hdr, RPC_ACCEPTED);
      return conn;
    }
    Atomics.wait(ch.hdr, RPC_CONN, conn, RPC_WAIT_MS);
  }
};

// client: start a new connection, and wait for the server to accept it (it resets the rings)
const _wllama_rpc_connect = (port) => {
  const ch = rpcChannels[port];
  if (!ch) return 0;
  const conn = Atomics.add(ch.hdr, RPC_CONN, 1) + 1;
  // the server can be waiting for data of the previous connection
  rpcWakeAll(ch.hdr);
  while (true) {
    if (Atomics.load(ch.hdr, RPC_FAILED) !== 0) return 0;
    const accepted = Atomics.load(ch.hdr, RPC_ACCEPTED);
    // a newer connection was accepted: this one is already closed
    if (accepted >= conn) return accepted === conn ? conn : 0;
    Atomics.wait(ch.hdr, RPC_ACCEPTED, accepted, RPC_WAIT_MS);
  }
};

// head and tail count bytes and wrap at 2^31, (head - tail) | 0 is still the used size
const _wllama_rpc_send = (port, conn, ptr, size) => {
  const ch = rpcChannels[port];
  const { hdr, cap, tx } = ch;
  let done = 0;
  while (done < size) {
    if (!rpcIsOpen(ch, conn)) return 0;
    const head = Atomics.load(hdr, tx.head);
    const tail = Atomics.load(hdr, tx.tail);
    const free = cap - ((head - tail) | 0);
    if (free === 0) {
      Atomics.wait(hdr, tx.tail, tail, RPC_WAIT_MS);
      continue;
    }
    const pos = head & (cap - 1);
    const n = Math.min(free, size - done, cap - pos);
    tx.data.set(rpcHeapU8().subarray(ptr + done, ptr + done + n), pos);
    Atomics.store(hdr, tx.head, (head + n) | 0);
    Atomics.notify(hdr, tx.head);
    done += n;
  }
  return 1;
};

const _wllama_rpc_recv = (port, conn, ptr, size) => {
  const ch = rpcChannels[port];
  const { hdr, cap, rx } = ch;
  let done = 0;
  while (done < size) {
    const head = Atomics.load(hdr, rx.head);
    const tail = Atomics.load(hdr, rx.tail);
    const used = (head - tail) | 0;
    if (used === 0) {
      if (!rpcIsOpen(ch, conn)) return 0;
      Atomics.wait(hdr, rx.head, head, RPC_WAIT_MS);
      continue;
    }
    const pos = tail & (cap - 1);
    const n = Math.min(used, size - done, cap - pos);
    rpcHeapU8().set(rx.data.subarray(pos, pos + n), ptr + done);
    Atomics.store(hdr, rx.tail, (tail + n) | 0);
    Atomics.notify(hdr, rx.tail);
    done += n;
  }
  return 1;
};

const _wllama_rpc_close = (port, conn) => {
  const ch = rpcChannels[port];
  if (!ch) return;
  Atomics.store(ch.hdr, RPC_CLOSED, conn);
  rpcWakeAll(ch.hdr);
};

// server: the wasm failed, so the client fails its pending and next calls instead of waiting forever
const rpcFailAll = () => {
  for (const ch of Object.values(rpcChannels)) {
    Atomics.store(ch.hdr, RPC_FAILED, 1);
    rpcWakeAll(ch.hdr);
  }
};

// pthread workers get the channels as their first message, see the Worker wrapper in llama-cpp.js
self.addEventListener('message', (e) => {
  if (e.data?.cmd === 'wllamaRpc') {
    rpcSetChannels(e.data.channels);
    e.stopImmediatePropagation();
  }
});
`,bn=new WeakMap,mt=n=>bn.get(n),pt=class{isSupported(){var n;return typeof navigator<"u"&&"storage"in navigator&&!!((n=navigator.storage)!=null&&n.getDirectory)}read(n){return d(this,null,function*(){try{const r=yield(yield(yield oe()).getFileHandle(n)).getFile();return bn.set(r,[vn,n]),r}catch{return null}})}write(n,e,t,r=0){return d(this,null,function*(){const s=yield De(n,r),a=e.getReader();try{for(;;){const{done:o,value:i}=yield a.read();if(o)break;yield s.write(i)}}finally{yield s.close()}})}canWriteAt(){return!0}openWriter(n,e){return d(this,null,function*(){const t=yield De(n,e);let r=Promise.resolve();const s=a=>r=r.then(a,a);return{write:(a,o)=>s(()=>t.writeAt(a,o)),close:()=>s(()=>t.close())}})}getSize(n){return d(this,null,function*(){try{return(yield(yield(yield oe()).getFileHandle(n)).getFile()).size}catch{return-1}})}list(){return d(this,null,function*(){const n=yield oe(),e=[];try{for(var t=sn(n.entries()),r,s,a;r=!(s=yield t.next()).done;r=!1){const[o,i]=s.value;if(i.kind==="file"){const l=yield i.getFile();e.push({key:o,size:l.size})}}}catch(o){a=[o]}finally{try{r&&(s=t.return)&&(yield s.call(t))}finally{if(a)throw a[0]}}return e})}delete(n){return d(this,null,function*(){try{yield(yield oe()).removeEntry(n)}catch(e){if((e==null?void 0:e.name)!=="NotFoundError")throw e}})}},vn="cache";function oe(){return d(this,null,function*(){return(yield navigator.storage.getDirectory()).getDirectoryHandle(vn,{create:!0})})}function De(n,e){return d(this,null,function*(){const t=wn(ft);let r,s;t.onmessage=o=>{o.data.ok?r(null):o.data.err&&s(o.data.err)},t.onerror=o=>{var i;return s==null?void 0:s((i=o.message)!=null?i:o)};const a=o=>new Promise((i,l)=>{r=i,s=l,t.postMessage(o,yn()?void 0:{transfer:"buf"in o&&o.buf?[o.buf.buffer]:[]})});return yield a({action:"open",filename:n,offset:e}),{write:o=>a({action:"write",buf:o}),writeAt:(o,i)=>a({action:"write-at",buf:i,pos:o}),close:()=>d(this,null,function*(){yield a({action:"close"}),t.terminate()})}})}var _t="fs.read_req",We="wllama_js",gt=`
if (!WebAssembly.Suspending) {
  // JSPI not available - stubs that keep the import/export tables valid.
  // Suspending wraps imports: identity is fine since async imports won't be called.
  WebAssembly.Suspending = function (fn) {
    // console.log(fn.toString());
    return fn;
  };
  // promising wraps exports: must return a Promise so ccall's ret.then() works.
  WebAssembly.promising = function (fn) {
    return function (...args) {
      try {
        return Promise.resolve(fn(...args));
      } catch (e) {
        return Promise.reject(e);
      }
    };
  };
}
`,_e=class{constructor(n,e,t,r){_(this,"resources"),_(this,"logger"),_(this,"suppressNativeLog"),_(this,"taskQueue",[]),_(this,"taskId",1),_(this,"resultQueue",[]),_(this,"busy",!1),_(this,"exited",!1),_(this,"exitCtrl",new AbortController),_(this,"worker"),_(this,"multiThread"),_(this,"nbThread"),_(this,"useAsyncFile"),_(this,"fileBlobs",new Map),this.resources=n,this.nbThread=e,this.multiThread=e>0,this.logger=r,this.suppressNativeLog=t,this.useAsyncFile=le(n.compat)}compileWasm(){return d(this,null,function*(){const n=this.resources.wasmPath,e=()=>fetch(n,{credentials:"same-origin",signal:this.exitCtrl.signal});if(typeof WebAssembly.compileStreaming=="function")try{return yield WebAssembly.compileStreaming(e())}catch(r){this.throwIfExited(),this.logger.warn(`wasm streaming compile failed: ${r}; falling back to ArrayBuffer instantiation`)}const t=yield e();if(!t.ok)throw new Error(`Failed to fetch wasm from ${n}`);return yield WebAssembly.compile(yield t.arrayBuffer())})}getModuleCode(n){return d(this,null,function*(){let e;if(this.resources.jsPath)if(this.resources.jsPath.code)e=this.resources.jsPath.code;else if(ue(this.resources.jsPath)){const t=yield fetch(this.resources.jsPath,{signal:this.exitCtrl.signal});if(!t.ok)throw new Error(`Failed to fetch worker code from ${this.resources.jsPath}`);e=yield t.text()}else throw new Error("No JS code provided for worker");else return this.getEmbeddedModuleCode(n);return e.includes("var Module")?e:(this.logger.warn('The worker JS has no emscripten code, using the JS embedded in the wasm file. The "worker" option of setCompat() is no longer needed.'),this.getEmbeddedModuleCode(n))})}getEmbeddedModuleCode(n){const e=WebAssembly.Module.customSections(n,We);if(e.length===0)throw new Error(`The wasm file "${this.resources.wasmPath}" does not contain the JS code ("${We}" section). Make sure the wasm file comes from the same version of wllama.`);return new TextDecoder().decode(e[0])}throwIfExited(){if(this.exited)throw new v("The model was unloaded","model_not_loaded")}moduleInit(n,e){return d(this,null,function*(){let t,r;try{t=yield this.compileWasm(),r=gt+(yield this.getModuleCode(t))}catch(c){throw this.throwIfExited(),c}this.throwIfExited(),this.resources.noWebGPU&&(r='try{Object.defineProperty(WorkerNavigator.prototype,"gpu",{get:()=>({requestAdapter:async()=>null})});}catch(e){}'+r);let s=r.replace("var Module","var ___Module");const a={pathConfig:{"wllama.wasm":this.resources.wasmPath},nbThread:this.nbThread,compat:this.resources.compat},o=[`const RUN_OPTIONS = ${JSON.stringify(a)};`,ht,`function wModuleInit() { ${s}; return Module; }`,Oe,ut].join(`;

`);this.worker=wn(o),this.worker.onmessage=this.onRecvMsg.bind(this),this.worker.onerror=this.logger.error;const i=yield this.pushTask({verb:"module.init",args:[new Blob([Oe,`;
`,r],{type:"text/javascript"}),this.useAsyncFile,t,e],callbackId:this.taskId++}),l=[];for(const c of n){const u=!this.useAsyncFile,y=yield this.fileAlloc(c.name,c.blob.size,u,this.useAsyncFile?mt(c.blob):void 0);l.push(R({id:y},c)),this.useAsyncFile&&this.fileBlobs.set(c.name,c.blob)}return this.useAsyncFile||(yield Promise.all(l.map(c=>this.fileWrite(c.id,c.blob)))),i})}wllamaStart(){return d(this,null,function*(){const n=yield this.pushTask({verb:"wllama.start",args:[],callbackId:this.taskId++});return this.parseResult(n)})}wllamaAction(n,e){return d(this,null,function*(){const t=et(e),r=yield this.pushTask({verb:"wllama.action",args:[n,t],callbackId:this.taskId++}),s=Zn(r);if(s._name==="erro_evt")throw new v(s.message,"inference_error");return s})}wllamaExit(){return d(this,null,function*(){this.worker&&this.worker.terminate(),this.exited=!0,this.exitCtrl.abort(),this.rejectAll(new v("The model was unloaded","model_not_loaded"))})}rpcServe(n,e){return d(this,null,function*(){yield this.pushTask({verb:"rpc.serve",args:[n,e],callbackId:this.taskId++})})}wllamaDebug(){return d(this,null,function*(){const n=yield this.pushTask({verb:"wllama.debug",args:[],callbackId:this.taskId++});return JSON.parse(n)})}fileAlloc(n,e,t,r){return d(this,null,function*(){return(yield this.pushTask({verb:"fs.alloc",args:[n,e,t,r],callbackId:this.taskId++})).fileId})}fileWrite(n,e){return d(this,null,function*(){const t=e.stream().getReader();let r=0;for(;;){const{done:s,value:a}=yield t.read();if(s)break;const o=a.byteLength;yield this.pushTask({verb:"fs.write",args:[n,a,r],callbackId:this.taskId++},[a.buffer]),r+=o}})}fileReadResponse(n,e,t){return d(this,null,function*(){var r;try{const s=this.fileBlobs.get(n);if(!s)throw new Error(`blob not found for name="${n}"`);const o=yield s.slice(e,e+t).arrayBuffer();this.worker.postMessage({verb:"fs.read_res",args:[o]},{transfer:[o]})}catch(s){this.logger.error("fileReadResponse failed, terminating worker:",s),(r=this.worker)==null||r.terminate(),this.worker=void 0,this.abort(`File read failed: ${s}`,s.stack||"")}})}parseResult(n){const e=JSON.parse(n);if(e&&e.error)throw new Ke("Unknown error, please see console.log","");return e}pushTask(n,e){return new Promise((t,r)=>{if(this.exited){r(new v("The model was unloaded","model_not_loaded"));return}this.taskQueue.push({resolve:t,reject:r,param:n,buffers:e}),this.runTaskLoop()})}runTaskLoop(){return d(this,null,function*(){var n;if(!this.busy){for(this.busy=!0;;){const e=this.taskQueue.shift();if(!e)break;this.resultQueue.push(e),this.worker.postMessage(e.param,yn()?void 0:{transfer:(n=e.buffers)!=null?n:[]})}this.busy=!1}})}onRecvMsg(n){if(!n.data)return;const{verb:e,args:t}=n.data;if(e&&e.startsWith("console.")){if(this.suppressNativeLog)return;e.endsWith("debug")&&this.logger.debug(...t),e.endsWith("log")&&this.logger.log(...t),e.endsWith("warn")&&this.logger.warn(...t),e.endsWith("error")&&this.logger.error(...t);return}else if(e==="signal.abort"){const[o,i,l,c]=t;c&&this.logger.error(c);let u="",y=String(i).replace("Build with -sASSERTIONS for more info.","");o==="abort"?(y=`(ABORT) ${y}`,u=l.replace(/\|/g,`
`)):o==="exception"&&(u=l),this.logger.error(`Stack trace (${o}):
`+u),this.abort(y,u);return}if(e===_t){const[o,i,l]=t;this.fileReadResponse(o,i,l).catch(()=>{});return}const{callbackId:r,result:s,err:a}=n.data;if(r){const o=this.resultQueue.findIndex(i=>i.param.callbackId===r);if(o!==-1){const i=this.resultQueue.splice(o,1)[0];a?i.reject(a):i.resolve(s)}else this.logger.error(`Cannot find waiting task with callbackId = ${r}`)}}abort(n,e){this.rejectAll(new Ke(n.length==0?"(unknown error)":n,e))}rejectAll(n){for(;this.resultQueue.length>0;){const e=this.resultQueue.pop();if(!e)break;e.reject(n)}for(;this.taskQueue.length>0;){const e=this.taskQueue.pop();if(!e)break;e.reject(n)}}},Ne="https://huggingface.co",yt=["Q4_K_M","Q8_0"];function wt(n,e){return d(this,null,function*(){var t;const r=`${Ne}/api/models/${n}/tree/main?recursive=true`,s={Accept:"application/json"};e&&(s.Authorization=`Bearer ${e}`);const a=yield fetch(r,{headers:s});if(!a.ok){let o=a.statusText;try{o=(t=(yield a.json()).error)!=null?t:o}catch{}throw new Error(`HF API error (${a.status}): ${o}`)}return a.json()})}function ge(n,e){const t=e.match(/^(.+)-(\d{5})-of-(\d{5})\.gguf$/i);if(!t)return e;const r=`${t[1]}-00001-of-${t[3]}.gguf`;return n.some(s=>s.path===r)?r:e}function ze(n,e,t){const r=n.filter(s=>{if(s.type!=="file"||!s.path.toLowerCase().endsWith(".gguf"))return!1;const a=s.path.toLowerCase().includes("mmproj");return t?a:!a});if(r.length===0)return null;if(e){const s=e.toUpperCase(),a=r.find(o=>o.path.toUpperCase().includes(s));return a?ge(r,a.path):null}for(const s of yt){const a=r.find(o=>o.path.toUpperCase().includes(s));if(a)return ge(r,a.path)}return ge(r,r[0].path)}function bt(n){return d(this,null,function*(){const{repo:e,file:t,quant:r,mmprojFile:s,mmprojQuant:a,hfToken:o}=n,i=yield wt(e,o),l=t??ze(i,r,!1);if(!l)throw new Error(`No GGUF file found in repo "${e}"`);const c={url:`${Ne}/${e}/resolve/main/${l}`};if(s||a!==void 0){const u=s??ze(i,a,!0);u&&(c.mmprojUrl=`${Ne}/${e}/resolve/main/${u}`)}if(o){const u=new URLSearchParams({token:o});c.url+=`?${u}`,c.mmprojUrl&&(c.mmprojUrl+=`?${u}`)}return c})}function vt(n,e){return d(this,null,function*(){if(!n.includes("/resolve/"))return;const t=n.replace("/resolve/","/raw/");try{const s=(yield fetch(t,{headers:e}).then(a=>a.text())).match(/^oid sha256:([0-9a-f]{64})$/m);return s?s[1]:void 0}catch{return}})}function ye(n){return{algorithm:"SHA-256",value:n}}var kt=class{isSupported(){var n;return typeof navigator<"u"&&typeof((n=navigator.crossOriginStorage)==null?void 0:n.getFileHandle)=="function"}read(n){return d(this,null,function*(){try{return(yield navigator.crossOriginStorage.getFileHandle(ye(n))).getFile()}catch{return null}})}write(n,e){return d(this,null,function*(){const r=yield(yield navigator.crossOriginStorage.getFileHandle(ye(n),{create:!0,origins:"*"})).createWritable(),s=e.getReader();try{for(;;){const{done:a,value:o}=yield s.read();if(a)break;yield r.write(o)}}finally{yield r.close()}})}getSize(n){return d(this,null,function*(){try{return(yield(yield navigator.crossOriginStorage.getFileHandle(ye(n))).getFile()).size}catch{return-1}})}list(){return d(this,null,function*(){throw new Error("not implemented")})}delete(n){return d(this,null,function*(){throw new Error("not implemented")})}},Mt=class{constructor(){_(this,"cos",new kt),_(this,"priv",new pt)}isSupported(){return this.priv.isSupported()}read(n,e){return d(this,null,function*(){if(e!=null&&e.sha256&&this.cos.isSupported()){const t=yield this.cos.read(e.sha256);if(t)return t}return this.priv.read(n)})}write(n,e,t,r=0){return d(this,null,function*(){if(t!=null&&t.sha256&&this.cos.isSupported()){if(r>0)throw new Error("COS backend cannot write at an offset");yield this.cos.write(t.sha256,e)}else yield this.priv.write(n,e,void 0,r)})}canWriteAt(n){return!(n!=null&&n.sha256&&this.cos.isSupported())}openWriter(n,e,t){if(!this.canWriteAt(t))throw new Error("COS backend cannot write at an offset");return this.priv.openWriter(n,e)}getSize(n,e){return d(this,null,function*(){if(e!=null&&e.sha256&&this.cos.isSupported()){const t=yield this.cos.getSize(e.sha256);if(t!==-1)return t}return this.priv.getSize(n)})}list(){return d(this,null,function*(){return this.priv.list()})}delete(n){return d(this,null,function*(){return this.priv.delete(n)})}},J="__metadata__",ne="__partial__",St=5,Nt=4,we={partsMinSize:64*1024*1024,partSize:32*1024*1024,savePrefixEvery:256*1024*1024},At="polyfill_for_older_version";function be(n){if(n&&n.sha256)return{sha256:n.sha256}}var Et=class{constructor(n=[new Mt]){_(this,"sb");for(const e of n)if(e.isSupported()){this.sb=e;return}throw new Error("No supported storage backend found")}getNameFromURL(n){return d(this,null,function*(){return ke(n,"")})}write(n,e,t){return d(this,null,function*(){yield this.sb.write(n,e),yield this.writeMetadata(n,t)})}download(n){return d(this,arguments,function*(e,t={}){var r,s,a,o,i,l,c,u,y,b,h,f,N,m,p,g;const A=yield ke(e,""),k=yield vt(e,(r=t.headers)!=null?r:{}),P=k?{sha256:k}:void 0,j=(o=(a=(s=this.sb).canWriteAt)==null?void 0:a.call(s,P))!=null?o:!1;let M=0,x="";const q=yield this.sb.getSize(A,P);if(q!==-1){const U=yield this.readMetadata(A);if((U==null?void 0:U.originalURL)===e&&U.originalSize===q){const z=R(R({},U),(i=t.metadataAdditional)!=null?i:{});JSON.stringify(z)!==JSON.stringify(U)&&(yield this.writeMetadata(A,z));return}const E=U?null:yield this.readMetadata(`${ne}${A}`),Q=Math.min((l=E==null?void 0:E.contiguous)!=null?l:q,q);if(j&&(E==null?void 0:E.originalURL)===e&&Je(E.etag)&&Q<E.originalSize)M=Q,x=E.etag;else{const z=yield fetch(e,R({method:"HEAD"},t.headers?{headers:t.headers}:{})),G=parseInt((c=z.headers.get("content-length"))!=null?c:"0",10),se=He(z.headers.get("etag")),fe=(E==null?void 0:E.contiguous)===void 0||E.contiguous===G;if(G>0&&G===q&&fe){yield this.writeMetadata(A,R({originalURL:e,originalSize:G,etag:se,sha256:k},(u=t.metadataAdditional)!=null?u:{}));return}yield this.sb.delete(A),yield this.sb.delete(`${J}${A}`)}}const O=(y=t.retries)!=null?y:St,D=t.progressCallback;let T=0,S=0,C=0,W=M,L=M>0,F=M,$=j;const w=Ge(t.headers);for(;;){let U=!1;try{const E=yield fetch(e,R({headers:R(R({},w),M>0||$?{Range:`bytes=${M}-`}:{})},t.signal?{signal:t.signal}:{}));if(E.status===416&&M>0){M=0,L=!1;continue}if(!E.ok||!E.body)throw new Be(`Failed to fetch ${e}: HTTP ${E.status}`);const Q=(b=E.headers.get("etag"))!=null?b:"",z=ve(E);if(M>0){if(!(E.status===206&&Q===x&&(z==null?void 0:z.start)===M)&&(M=0,L=!1,E.status===206)){yield E.body.cancel();continue}}else if(E.status===206&&!z){if(yield E.body.cancel(),!$)throw new Error(`A partial response that cannot be checked: ${e}`);$=!1;continue}else if(E.status===206&&z&&z.start!==0)throw yield E.body.cancel(),new Error(`Wrong range from the server: ${e}`);x=Q,T=E.status===206?(h=z==null?void 0:z.total)!=null?h:0:parseInt((f=E.headers.get("content-length"))!=null?f:"0",10),L=j&&Je(x)&&T>0,L&&M===0&&(yield this.sb.delete(A),yield this.writeMetadata(`${ne}${A}`,{originalURL:e,originalSize:T,etag:x})),S=M;const G=(N=t.connections)!=null?N:Nt;if(L&&E.status===206&&G>1&&T-M>=we.partsMinSize&&this.sb.openWriter){let X=0;if(yield this.downloadParts({url:e,fileKey:A,hint:P,response:E,offset:M,total:T,etag:x,connections:G,options:t,onBytes:Z=>{S+=Z;const ee=Date.now();D&&ee-X>100&&(X=ee,D({loaded:S,total:T}))},onPrefix:Z=>F=Z}),D==null||D({loaded:S,total:T}),S<T)throw new Error(`Incomplete download: ${S} of ${T} bytes`);break}let se=0;const fe=new TransformStream({transform(X,Z){if(S+=X.byteLength,D){const ee=Date.now();ee-se>100&&(se=ee,D({loaded:S,total:T}))}Z.enqueue(X)},flush(){D==null||D({loaded:S,total:T||S})}});if(U=!0,yield this.sb.write(A,E.body.pipeThrough(fe),P,M),T>0&&S<T)throw new Error(`Incomplete download: ${S} of ${T} bytes`);break}catch(E){if(E instanceof Be||((m=t.signal)==null?void 0:m.aborted)||(E==null?void 0:E.name)==="QuotaExceededError"||(E==null?void 0:E.name)==="NoModificationAllowedError")throw E;const z=L?yield this.sb.getSize(A,P):0,G=Math.min(z,U?S:F);if(F=G,G>W?(C=0,W=G):C++,O===0||C>O)throw E;M=Math.max(G,0),C>0&&(yield tt(1e3*In(2,C-1)),(p=t.signal)==null||p.throwIfAborted())}}const I=R({originalURL:e,originalSize:T||S,etag:He(x)},(g=t.metadataAdditional)!=null?g:{});k&&(I.sha256=k),yield this.writeMetadata(A,I),yield this.sb.delete(`${J}${ne}${A}`)})}downloadParts(n){return d(this,null,function*(){var e,t,r,s;const{url:a,fileKey:o,offset:i,total:l,etag:c}=n,u=we.partSize,y=Math.ceil((l-i)/u),b=S=>[i+S*u,Math.min(l,i+(S+1)*u)];let h=Promise.resolve();const f=S=>h=h.then(()=>this.writeMetadata(`${ne}${o}`,{originalURL:a,originalSize:l,etag:c,contiguous:S}));yield f(i),n.onPrefix(i);const N=yield this.sb.openWriter(o,i,n.hint),m=new AbortController,p=()=>m.abort();(e=n.options.signal)==null||e.addEventListener("abort",p);const g=new Array(y).fill(!1);let A=0,k=i;const P=S=>d(this,null,function*(){for(g[S]=!0;A<y&&g[A];)A++;const C=Math.min(l,i+A*u);n.onPrefix(C),C-k>=we.savePrefixEvery&&(k=C,yield f(C))}),j=(S,C,W)=>d(this,null,function*(){const L=S.getReader(),F=()=>L.cancel().catch(()=>{});m.signal.addEventListener("abort",F);let $=C;try{for(;$<W;){const{done:w,value:I}=yield L.read();if(w&&m.signal.aborted)throw new DOMException("Aborted","AbortError");if(w)throw new Error(`Incomplete part: ${$} of ${W} bytes`);const U=Math.min(I.byteLength,W-$);yield N.write($,I.subarray(0,U)),$+=U,n.onBytes(U)}}finally{m.signal.removeEventListener("abort",F),L.cancel().catch(()=>{})}});let M=1;const x=()=>d(this,null,function*(){for(var S,C,W,L;M<y;){const F=M++,[$,w]=b(F),I=yield fetch(a,{headers:B(R({},Ge(n.options.headers)),{Range:`bytes=${$}-${w-1}`}),signal:m.signal});if(I.status!==206||!I.body||((S=I.headers.get("etag"))!=null?S:"")!==c||((C=ve(I))==null?void 0:C.start)!==$||((W=ve(I))==null?void 0:W.total)!==l)throw(L=I.body)==null||L.cancel().catch(()=>{}),new Error(`The file changed on the server or the range is not supported: ${a}`);yield j(I.body,$,w),yield P(F)}}),O=[d(this,null,function*(){yield j(n.response.body,...b(0)),yield P(0),yield x()}),...Array.from({length:n.connections-1},x)].map(S=>S.catch(C=>{throw m.abort(),C})),D=yield Promise.allSettled(O);(t=n.options.signal)==null||t.removeEventListener("abort",p),yield N.close();const T=D.flatMap(S=>S.status==="rejected"?[S.reason]:[]);if(T.length>0)throw(r=n.options.signal)!=null&&r.aborted?n.options.signal.reason:(s=T.find(S=>(S==null?void 0:S.name)!=="AbortError"))!=null?s:T[0]})}open(n){return d(this,null,function*(){const e=be(yield this.getMetadata(n)),t=yield this.sb.read(n,e);if(t)return t;const r=yield ke(n,""),s=be(yield this.getMetadata(r));return this.sb.read(r,s)})}getSize(n){return d(this,null,function*(){const e=be(yield this.getMetadata(n));return this.sb.getSize(n,e)})}getMetadata(n){return d(this,null,function*(){const e=yield this.readMetadata(n);if(e)return e;const t=yield this.sb.getSize(n);return t>0?{etag:At,originalSize:t,originalURL:""}:null})}readMetadata(n){return d(this,null,function*(){const e=yield this.sb.read(`${J}${n}`);if(!e)return null;try{return yield new Response(e).json()}catch{return null}})}list(){return d(this,null,function*(){const n=yield this.sb.list(),e={};for(const{key:r}of n)if(r.startsWith(J)){const s=yield this.sb.read(r);if(s){const a=yield new Response(s).json().catch(()=>null);e[r.slice(J.length)]=a}}const t=[];for(const{key:r,size:s}of n)r.startsWith(J)||t.push({name:r,size:s,metadata:e[r]||{originalSize:s,originalURL:"",etag:""}});return t})}clear(){return d(this,null,function*(){yield this.deleteMany(()=>!0)})}delete(n){return d(this,null,function*(){const e=yield this.getNameFromURL(n);yield this.deleteMany(t=>t.name===n||t.name===e)})}deleteMany(n){return d(this,null,function*(){const e=yield this.list();for(const t of e)n(t)&&(yield this.sb.delete(t.name),yield this.sb.delete(`${J}${t.name}`),yield this.sb.delete(`${J}${ne}${t.name}`))})}writeMetadata(n,e){return d(this,null,function*(){const t=new Blob([JSON.stringify(e)],{type:"text/plain"});yield this.sb.write(`${J}${n}`,t.stream())})}},kn=Et,Be=class extends Error{};function Ge(n){return Object.fromEntries(Object.entries(n??{}).filter(([e])=>e.toLowerCase()!=="range"))}function He(n){return(n||"").replace(/[^A-Za-z0-9]/g,"")}function Je(n){return!!n&&!n.startsWith("W/")}function ve(n){var e;const t=/^bytes (\d+)-\d+\/(\d+|\*)$/.exec((e=n.headers.get("content-range"))!=null?e:"");return t?{start:parseInt(t[1],10),total:t[2]==="*"?0:parseInt(t[2],10)}:null}function ke(n,e){return d(this,null,function*(){const t=yield crypto.subtle.digest("SHA-1",new TextEncoder().encode(n)),s=Array.from(new Uint8Array(t)).map(a=>a.toString(16).padStart(2,"0")).join("");return`${e}${s}_${n.split("/").pop()}`})}var xt=3,Ae=class{constructor(n,e,t,r,s={}){_(this,"modelManager"),_(this,"url"),_(this,"mmprojUrl"),_(this,"draftUrl"),_(this,"loraUrls"),_(this,"size"),_(this,"files");var a;this.modelManager=n,this.url=e,this.mmprojUrl=t,this.draftUrl=s.draftUrl,this.loraUrls=(a=s.loraUrls)!=null?a:[],r?(this.files=this.getAllFiles(r),this.size=he(this.files.map(o=>o.metadata.originalSize))):(this.files=[],this.size=0)}open(){return d(this,null,function*(){if(this.size===-1)throw new v("Model is deleted from the cache; Call ModelManager.downloadModel to re-download the model","load_error");const n=[];for(const e of this.files){const t=yield this.modelManager.cacheManager.open(e.name);if(!t)throw new Error(`Failed to open file ${e.name}; Hint: the model may be invalid, please refresh it`);n.push(t)}return n})}validate(){const n=this.getAllUrls().length;if(this.size===-1)return"deleted";if(this.size<16||this.files.length!==n)return"invalid";for(const e of this.files)if(!e.metadata||e.metadata.originalSize!==e.size)return"invalid";return"valid"}refresh(){return d(this,arguments,function*(n={}){var e;const t=this.getAllUrls(),r=t.map((c,u)=>({url:c,index:u}));this.modelManager.logger.debug("Downloading model files:",t);const s=(e=this.modelManager.params.parallelDownloads)!=null?e:xt,a=yield this.getTotalDownloadSize(t),o=[],i=()=>d(this,null,function*(){for(;r.length>0;){const c=r.shift();if(!c)break;yield this.modelManager.cacheManager.download(c.url,B(R({},n),{metadataAdditional:{originalURL:c.url,mmprojURL:this.mmprojUrl,draftURL:this.draftUrl,loraURLs:this.loraUrls.length?this.loraUrls:void 0},progressCallback:({loaded:u})=>{var y;o[c.index]=u,(y=n.progressCallback)==null||y.call(n,{loaded:he(o),total:a})}}))}}),l=[];for(let c=0;c<s;c++)l.push(i()),o.push(0);if(yield Promise.all(l),this.files=this.getAllFiles(yield this.modelManager.cacheManager.list()),this.files.length!==t.length)throw new Error(`Model file not found after download: ${this.url}`);this.size=this.files.reduce((c,u)=>c+u.metadata.originalSize,0)})}remove(){return d(this,null,function*(){this.files=this.getAllFiles(yield this.modelManager.cacheManager.list()),yield this.modelManager.cacheManager.deleteMany(n=>!!this.files.find(e=>e.name===n.name)),this.size=-1})}getAllUrls(){const n=[...Mn.parseModelUrl(this.url)];return this.mmprojUrl&&n.push(this.mmprojUrl),this.draftUrl&&n.push(this.draftUrl),n.push(...this.loraUrls),[...new Set(n)]}getAllFiles(n){const e=[];for(const t of this.getAllUrls()){const r=n.find(s=>s.metadata.originalURL===t);r&&e.push(r)}return e}getTotalDownloadSize(n){return d(this,null,function*(){const t=(yield Promise.all(n.map(r=>fetch(r,{method:"HEAD"})))).map(r=>Number(r.headers.get("content-length")||"0"));return he(t)})}},Mn=class Sn{constructor(e={}){_(this,"cacheManager"),_(this,"params"),_(this,"logger"),this.cacheManager=e.cacheManager||new kn,this.params=e,this.logger=e.logger||console}static parseModelUrl(e){var t;if(Array.isArray(e))return e;const r=/-(\d{5})-of-(\d{5})\.gguf(?:\?.*)?$/,s=e.match(/\.gguf(\?.*)?$/),a=(t=s==null?void 0:s[1])!=null?t:"",o=e.match(r);if(!o)return[e];const i=e.replace(r,""),l=o[2];return Array.from({length:Number(l)},(u,y)=>(y+1).toString().padStart(5,"0")).map(u=>`${i}-${u}-of-${l}.gguf${a}`)}getModels(){return d(this,arguments,function*(e={}){var t;const r=yield this.cacheManager.list();let s=[];for(const a of r){if(!a.metadata.originalURL)continue;const o=Sn.parseModelUrl(a.metadata.originalURL),i=a.metadata.mmprojURL,l=o.length===1||o[0]===a.metadata.originalURL,c=a.metadata.originalURL===a.metadata.draftURL||!!((t=a.metadata.loraURLs)!=null&&t.includes(a.metadata.originalURL));l&&!c&&s.push(new Ae(this,a.metadata.originalURL,i,r,{draftUrl:a.metadata.draftURL,loraUrls:a.metadata.loraURLs}))}return e.includeInvalid||(s=s.filter(a=>a.validate()==="valid")),s})}downloadModel(e){return d(this,arguments,function*(t,r={}){const s=ue(t)?{url:t}:t;if(!lt(s.url))throw new v(`Invalid model URL: ${s.url}; URL must ends with ".gguf"`,"download_error");const a=new Ae(this,s.url,s.mmprojUrl,void 0,{draftUrl:s.draftUrl,loraUrls:s.loraUrls});return a.validate()!=="valid"&&(yield a.refresh(r)),a})}getModelOrDownload(e){return d(this,arguments,function*(t,r={}){var s;const a=yield this.getModels(),o=(l,c)=>l.length===c.length&&l.every((u,y)=>u===c[y]),i=a.find(l=>{var c;return l.url===t.url&&l.mmprojUrl===t.mmprojUrl&&l.draftUrl===t.draftUrl&&o(l.loraUrls,(c=t.loraUrls)!=null?c:[])});return i?((s=r.progressCallback)==null||s.call(r,{loaded:i.size,total:i.size}),i):this.downloadModel(t,r)})}clear(){return d(this,null,function*(){yield this.cacheManager.clear()})}},Ye={wasm:"https://cdn.jsdelivr.net/npm/@wllama/wllama-compat@4.0.0/wasm/wllama.wasm"};B(R({},console),{debug:()=>{}});var v=class extends Error{constructor(n,e="unknown_error"){super(n),_(this,"type"),this.type=e}},ie=class extends Error{constructor(){super("Operation aborted"),_(this,"name","AbortError")}},Ke=class extends Error{constructor(n,e){super(n),_(this,"name","RuntimeError"),_(this,"stack"),this.stack=e}},Rt=n=>{const e=new Int16Array(n.length);for(let s=0;s<n.length;s++)e[s]=Math.max(-1,Math.min(1,n[s]))*32767;const t=new Uint8Array(e.buffer);let r="";for(let s=0;s<t.length;s+=32768)r+=String.fromCharCode(...t.subarray(s,s+32768));return btoa(r)},$t=8,Pt=20,Ct=class{constructor(n,e){this.proxy=n,this.reqId=e,_(this,"closed",!1),_(this,"pending",[]),_(this,"wakeUp",()=>{}),_(this,"sent",!1)}send(n){return d(this,null,function*(){if(!(yield this.proxy.wllamaAction("realtime_send",{_name:"rtsd_req",req_id:this.reqId,data_json:JSON.stringify(n)})).success)throw new v("Realtime session is closed","inference_error");this.sent=!0,this.wakeUp()})}appendAudio(n){return d(this,null,function*(){yield this.send({type:"input_audio_buffer.append",audio:Rt(n)})})}events(){return xe(this,null,function*(){let n=0;for(;this.pending.length>0||!this.closed;){if(this.pending.length>0){yield this.pending.shift();continue}const e=yield new V(this.proxy.wllamaAction("get_result",{_name:"gres_req",req_id:this.reqId}));e.has_more||(this.closed=!0),this.sent&&(this.sent=!1,n=0),e.data_json?(n=0,this.pending.push(...JSON.parse(e.data_json))):++n>$t&&(yield new V(new Promise(t=>{const r=setTimeout(t,Pt);this.wakeUp=()=>{clearTimeout(r),t()}})))}})}close(){return d(this,null,function*(){this.closed||(this.closed=!0,this.pending=[],this.wakeUp(),yield this.proxy.wllamaAction("cancel",{_name:"cncl_req",req_id:this.reqId}))})}},Nn=class Ee{constructor(e,t={}){_(this,"cacheManager"),_(this,"modelManager"),_(this,"compat",null),_(this,"proxy",null),_(this,"rpcWorkers",[]),_(this,"exitCount",0),_(this,"config"),_(this,"pathConfig"),_(this,"useMultiThread",!1),_(this,"nbThreads",1),_(this,"useEmbeddings",!1),_(this,"useRerank",!1),_(this,"loadedContextInfo",null),_(this,"seed"),_(this,"bosToken",-1),_(this,"eosToken",-1),_(this,"eotToken",-1),_(this,"eogTokens",new Set),_(this,"addBosToken",!1),_(this,"addEosToken",!1),_(this,"mediaMarker"),_(this,"chatTemplate"),_(this,"metadata"),_(this,"hasEncoder",!1),_(this,"decoderStartToken",-1),_(this,"chatTemplateKwargs",{});var r,s,a;if(ot(),!e)throw new v("AssetsPathConfig is required");this.pathConfig=e,this.config=t,this.cacheManager=(r=t.cacheManager)!=null?r:new kn,this.modelManager=(a=t.modelManager)!=null?a:new Mn({cacheManager:this.cacheManager,logger:(s=t.logger)!=null?s:console,parallelDownloads:t.parallelDownloads,allowOffline:t.allowOffline}),this.setCompat("default")}logger(){var e;return(e=this.config.logger)!=null?e:console}checkModelLoaded(){if(!this.isModelLoaded())throw new v("loadModel() is not yet called","model_not_loaded")}static getLibllamaVersion(){return pe}setCompat(e,t){this.compat=e==="default"?Ye:e}isModelLoaded(){return!!this.proxy&&!!this.metadata}getBOS(){return this.bosToken}getEOS(){return this.eosToken}getEOT(){return this.eotToken}isTokenEOG(e){return e===this.eosToken||e===this.eotToken||this.eogTokens.has(e)}getDecoderStartToken(){return this.decoderStartToken}getModelMetadata(){return this.checkModelLoaded(),this.metadata}isMultithread(){return this.checkModelLoaded(),this.useMultiThread}getNumThreads(){return this.checkModelLoaded(),this.useMultiThread?this.nbThreads:1}isEncoderDecoderArchitecture(){return this.checkModelLoaded(),this.hasEncoder}mustAddBosToken(){return this.checkModelLoaded(),this.addBosToken}mustAddEosToken(){return this.checkModelLoaded(),this.addEosToken}getChatTemplate(){var e;return this.checkModelLoaded(),(e=this.chatTemplate)!=null?e:null}isSupportWebGPU(){return qe()}loadModelFromUrl(e){return d(this,arguments,function*(t,r={}){var s;const a=ue(t)?{url:t}:t,i=((s=r.useCache)!=null?s:!0)?yield this.modelManager.getModelOrDownload(a,r):yield this.modelManager.downloadModel(a,r);return yield this.loadModel(i,r)})}loadModelFromHF(e){return d(this,arguments,function*(t,r={}){const s=yield bt(t);return yield this.loadModelFromUrl(s,r)})}loadModel(e){return d(this,arguments,function*(t,r={}){var s,a,o,i,l,c,u,y,b,h,f,N,m;let p;if(t instanceof Ae){const w=t;p=yield w.open();const I=w.draftUrl?w.files.findIndex(U=>U.metadata.originalURL===w.draftUrl):-1;if(I>=0){const[U]=p.splice(I,1);r=B(R({},r),{spec_draft_model:(s=r.spec_draft_model)!=null?s:U})}}else p=[...t];if(p.some(w=>w.size===0))throw new v("Input model (or splits) must be non-empty Blob or File","load_error");if(!this.pathConfig.default)throw new v('"default" is missing from pathConfig',"load_error");if(this.proxy)throw new v("Module is already initialized","load_error");const g=yield Fe(),A=Math.floor((navigator.hardwareConcurrency||1)/2),k=(a=r.n_threads)!=null?a:A;this.nbThreads=k,this.useMultiThread=g&&k>1;const P=((o=r.lora_adapters)!=null?o:[]).map(w=>R({},w)),j=P.flatMap(w=>w.blob?[w.blob]:[]);let M;try{M=yield rt(p,r.spec_draft_model instanceof Blob?r.spec_draft_model:void 0,j)}catch(w){throw new v(w.message,"load_error")}let x=0;const q=[...P.map(w=>{var I;const U=w.blob?`/models/${M.loras[x++].name}`:w.path;if(!U)throw new v("A LoRA adapter needs a path or a blob","load_error");return{path:U,scale:(I=w.scale)!=null?I:1}}),...M.loras.slice(j.length).map(w=>({path:`/models/${w.name}`,scale:1}))],O=this.getWorkerResources();r.n_gpu_layers===0?O.noWebGPU=!0:me()&&qe()&&(O.compat||de())&&this.logger().warn("WebGPU on Firefox is slower than on other browsers, due to a Firefox bug (https://bugzilla.mozilla.org/show_bug.cgi?id=1870699). wllama works around most of it, see https://github.com/ngxson/wllama/issues/296");const D=this.pickRpcWorkers(r,O),T=r.rpc_workers===void 0?this.autoRpcMemMax(M.llm,O):void 0;this.proxy=new _e(O,this.useMultiThread?k:0,(i=this.config.suppressNativeLog)!=null?i:!1,this.logger());let S=(l=r.log_level)!=null?l:2;this.config.suppressNativeLog&&(S=9999);const C=this.proxy,W=[],L=()=>d(this,null,function*(){if(this.proxy===C)yield this.exit();else{yield C.wllamaExit();for(const w of W)yield w.wllamaExit()}});let F;try{const w=yield this.startRpcWorkers(D,O,W);yield C.moduleInit(M.all,w),this.logger().debug("Calling wllamaStart...");const I=yield C.wllamaStart();if(!I.success)throw new v(`Error while calling start function, result = ${I}`);if(yield this.checkWasmVersion(I.version),this.logger().debug("Loading model..."),F=yield C.wllamaAction("load",{_name:"load_req",log_level:S,use_mmap:!le(O.compat),use_mlock:!1,n_gpu_layers:(c=r.n_gpu_layers)!=null?c:99999,token_embd_on_gpu:(u=r.token_embd_on_gpu)!=null?u:!0,rpc_mem_max:T,n_ctx:(y=r.n_ctx)!=null?y:1024,n_threads:this.useMultiThread?k:1,n_ctx_auto:!1,mmproj_path:M.mmproj?`/models/${pn}`:void 0,model_paths:M.llm.map(U=>`models/${U.name}`),embeddings:r.embeddings,offload_kqv:r.offload_kqv,n_batch:r.n_batch,n_ubatch:r.n_ubatch,pooling_type:r.pooling_type,rope_scaling_type:r.rope_scaling_type,rope_freq_base:r.rope_freq_base,rope_freq_scale:r.rope_freq_scale,yarn_ext_factor:r.yarn_ext_factor,yarn_attn_factor:r.yarn_attn_factor,yarn_beta_fast:r.yarn_beta_fast,yarn_beta_slow:r.yarn_beta_slow,yarn_orig_ctx:r.yarn_orig_ctx,cache_type_k:r.cache_type_k,cache_type_v:r.cache_type_v,n_parallel:(b=r.n_parallel)!=null?b:4,kv_unified:(h=r.kv_unified)!=null?h:!0,flash_attn:r.flash_attn,swa_full:r.swa_full,chat_template:r.chat_template,jinja:r.jinja,reasoning:r.reasoning,image_min_tokens:r.image_min_tokens,image_max_tokens:r.image_max_tokens,warmup:r.warmup,no_kv_offload:r.no_kv_offload,mmproj_offload:r.mmproj_offload,cont_batching:r.cont_batching,n_keep:r.n_keep,ctx_shift:r.ctx_shift,cache_idle_slots:r.cache_idle_slots,n_cache_reuse:r.n_cache_reuse,lora_paths:q.length?q.map(U=>U.path):void 0,lora_scales:q.length?q.map(U=>{var E;return(E=U.scale)!=null?E:1}):void 0,lora_init_without_apply:r.lora_init_without_apply,spec_draft_model:M.draft?`/models/${_n}`:r.spec_draft_model,spec_draft_ngl:r.spec_draft_ngl,spec_draft_n_max:r.spec_draft_n_max,spec_draft_n_min:r.spec_draft_n_min,spec_draft_p_min:r.spec_draft_p_min,spec_draft_threads:r.spec_draft_threads,spec_draft_threads_batch:r.spec_draft_threads_batch,spec_type:(N=r.spec_type)!=null?N:(f=M.draft)==null?void 0:f.spec_type,spec_ngram_simple_size_n:r.spec_ngram_simple_size_n,spec_ngram_simple_size_m:r.spec_ngram_simple_size_m,spec_ngram_simple_min_hits:r.spec_ngram_simple_min_hits,spec_ngram_mod_n_min:r.spec_ngram_mod_n_min,spec_ngram_mod_n_max:r.spec_ngram_mod_n_max,spec_ngram_mod_n_match:r.spec_ngram_mod_n_match,kv_overrides_keys:r.kv_overrides?Object.keys(r.kv_overrides):void 0,kv_overrides_vals:r.kv_overrides?Object.values(r.kv_overrides):void 0,reasoning_budget_tokens:r.reasoning_budget_tokens,reasoning_budget_message:r.reasoning_budget_message,reasoning_format:r.reasoning_format,skip_chat_parsing:r.skip_chat_parsing,prefill_assistant:r.prefill_assistant}),!F.success&&!F.n_rpc_workers)throw new v("Failed to load model","load_error")}catch(w){throw yield L(),w}if(!F.success){this.logger().debug(`The model does not fit in one wasm instance, using ${F.n_rpc_workers} rpc workers`);const w=this.exitCount;if(yield L(),this.exitCount!==w+1)throw new v("exit() was called while the model was loading","load_error");return yield this.loadModel(p,B(R({},r),{rpc_workers:F.n_rpc_workers}))}const $=B(R({},F),{metadata:{}});for(let w=0;w<F.metadata_key.length;w++)$.metadata[F.metadata_key[w]]=F.metadata_val[w];this.seed=r.seed,this.bosToken=$.token_bos,this.eosToken=$.token_eos,this.eotToken=$.token_eot,this.useEmbeddings=!!r.embeddings,this.useRerank=r.pooling_type=="rank",this.metadata={hparams:{nVocab:$.n_vocab,nCtxTrain:$.n_ctx_train,nEmbd:$.n_embd,nLayer:$.n_layer},meta:$.metadata},this.hasEncoder=!!$.has_encoder,this.decoderStartToken=$.token_decoder_start,this.addBosToken=$.add_bos_token,this.addEosToken=$.add_eos_token,this.chatTemplate=$.metadata["tokenizer.chat_template"],this.loadedContextInfo=$,this.eogTokens=new Set($.list_tokens_eog),this.mediaMarker=$.media_marker,this.chatTemplateKwargs=(m=r.default_template_kwargs)!=null?m:{},this.logger().debug({loadedCtxInfo:$})})}getLoadedContextInfo(){if(this.checkModelLoaded(),!this.loadedContextInfo)throw new v("Loaded context info is not available");return R({},this.loadedContextInfo)}createEmbedding(e){return d(this,null,function*(){if(this.checkModelLoaded(),!this.useEmbeddings)throw new v("Embeddings is not enabled. Please set it via LoadModelParams.embeddings");if(e.embd_normalize!==void 0&&(!Number.isInteger(e.embd_normalize)||e.embd_normalize<-1))throw new v("embd_normalize must be an integer >= -1","inference_error");const{input:t,files:r}=this.prepareEmbeddingInput(e.input),s=yield this.proxy.wllamaAction("embedding",{_name:"embd_req",data_json:JSON.stringify(B(R({},e),{input:t})),files:r.map(a=>new Uint8Array(a))});if(!s.success)throw new v(s.message||"Model failed to start inference","inference_error");return yield this.getResponse(e,!1,s.req_id)})}createRerank(e){return d(this,null,function*(){var t,r;if(this.checkModelLoaded(),!this.useEmbeddings||!this.useRerank)throw new v("Rerank is not enabled. Please set it via LoadModelParams: embeddings = true and pooling_type = rank");const s=(t=e.top_n)!=null?t:e.documents.length;let a=0;const o=[];for(let i=0;i<e.documents.length;i++){const l=yield this.proxy.wllamaAction("rerank",{_name:"rrnk_req",data_json:JSON.stringify({query:e.query,document:e.documents[i]})});if(!l.success)throw new v("Model failed to start reranking","inference_error");const{score:c,tokens_evaluated:u}=yield this.getSingleResult(l.req_id,"reranking");a+=u,o.push({index:i,score:c})}return o.sort((i,l)=>l.score-i.score),{model:(r=this.getModelMetadata().meta["general.name"])!=null?r:"",object:"list",usage:{prompt_tokens:a,total_tokens:a},results:o.slice(0,s).map(({index:i,score:l})=>({index:i,relevance_score:l}))}})}createSystemOne(e){return d(this,null,function*(){this.checkModelLoaded();const t=yield this.proxy.wllamaAction("systemone",{_name:"sys1_req",data_json:JSON.stringify(e)});if(!t.success)throw new v("Model failed to start systemone","inference_error");return yield this.getSingleResult(t.req_id,"systemone")})}createSpeech(e){return d(this,null,function*(){this.checkModelLoaded();const t=this.getSpeechChunks(e,this.proxy);if(e.stream)return t;try{for(var r=sn(t),s,a,o;s=!(a=yield r.next()).done;s=!1){const i=a.value;if(i.final)return{audio:i.audio,sample_rate:i.sample_rate}}}catch(i){o=[i]}finally{try{s&&(a=r.return)&&(yield a.call(r))}finally{if(o)throw o[0]}}throw new v("No speech result received","inference_error")})}createTranscription(e){return d(this,null,function*(){if(this.checkModelLoaded(),!this.supportInputModality("audio"))throw new v("Audio input is not supported by the loaded model","inference_error");if(e.stream&&e.onData)yield this.createCompletionImpl(e);else return e.stream?yield this.createCompletionGenerator(e):yield this.createCompletionImpl(B(R({},e),{stream:!1}))})}createRealtimeSession(){return d(this,arguments,function*(e={}){this.checkModelLoaded();const t=this.seed!==void 0?{seed:this.seed}:{},r=yield this.proxy.wllamaAction("realtime_start",{_name:"rtst_req",data_json:JSON.stringify(R(R({},t),e))});if(!r.success)throw new v(r.message||"Model failed to start realtime session","inference_error");return new Ct(this.proxy,r.req_id)})}createChatCompletion(e){return d(this,null,function*(){var t;if(Object.keys(this.chatTemplateKwargs).length>0&&(e=B(R({},e),{chat_template_kwargs:R(R({},this.chatTemplateKwargs),(t=e.chat_template_kwargs)!=null?t:{})})),e.stream&&e.onData)yield this.createCompletionImpl(e);else return e.stream?yield this.createCompletionGenerator(e):yield this.createCompletionImpl(B(R({},e),{stream:!1}))})}createCompletion(e){return d(this,null,function*(){if(e.stream&&e.onData)yield this.createCompletionImpl(e);else return e.stream?yield this.createCompletionGenerator(e):yield this.createCompletionImpl(B(R({},e),{stream:!1}))})}createCompletionImpl(e){return d(this,null,function*(){this.checkModelLoaded();const t=!!e.stream,r=!!e.messages,s=!!e.file,a={};this.seed!==void 0&&(a.seed=this.seed);let o=[];if(s){const l=e,{file:c}=l,u=$e(l,["file"]);o=[c];const y={};for(const b of["stream","max_tokens","temperature"])u[b]!==void 0&&(y[b]=String(u[b]));e=R(R({},u),y)}if(r){const l=this.prepareMultimodalInput(e);e=l.params,o=l.files}const i=yield this.proxy.wllamaAction("completion",{_name:"cmpl_req",is_chat:r,is_asr:s,data_json:JSON.stringify(R(R({},e),a)),files:o.map(l=>new Uint8Array(l))});if(!i.success)throw new v("Model failed to start inference","inference_error");return yield this.getResponse(e,t,i.req_id)})}createCompletionGenerator(e){return new Promise(t=>{const r=ct(s=>{this.createCompletionImpl(B(R({},e),{onData:a=>s(a)})).then(()=>s(void 0,!0)).catch(a=>s(void 0,!1,a))});t(r())})}supportInputModality(e){if(this.checkModelLoaded(),e==="image")return!!this.loadedContextInfo.has_image_input;if(e==="audio")return!!this.loadedContextInfo.has_audio_input;if(e==="video")return!!this.loadedContextInfo.has_video_input;throw new v("Unsupported modality: "+e,"unknown_error")}saveSlotState(e=0){return d(this,null,function*(){this.checkModelLoaded();const t=yield this.proxy.wllamaAction("slot_save",{_name:"slsv_req",id_slot:e});if(!t.success)throw new v(t.message||"Failed to save slot state","inference_error");return t.data})}restoreSlotState(e,t=0){return d(this,null,function*(){this.checkModelLoaded();const r=yield this.proxy.wllamaAction("slot_restore",{_name:"slrs_req",id_slot:t,data:e});if(!r.success)throw new v(r.message||"Failed to restore slot state","inference_error");return r.n_tokens})}tokenize(e){return d(this,arguments,function*(t,r={}){var s,a,o;this.checkModelLoaded();const i=yield this.proxy.wllamaAction("tokenize",{_name:"tokn_req",data_json:JSON.stringify({content:t,add_special:(s=r.addSpecial)!=null?s:!1,parse_special:(a=r.parseSpecial)!=null?a:!0,with_pieces:(o=r.withPieces)!=null?o:!1})});return JSON.parse(i.data_json).tokens})}detokenize(e){return d(this,null,function*(){this.checkModelLoaded();const t=yield this.proxy.wllamaAction("detokenize",{_name:"dtkn_req",data_json:JSON.stringify({tokens:e})});return JSON.parse(t.data_json).content})}exit(){return d(this,null,function*(){this.exitCount++;const e=this.proxy,t=this.rpcWorkers;this.proxy=null,this.rpcWorkers=[],yield e==null?void 0:e.wllamaExit();for(const r of t)yield r.wllamaExit()})}pickRpcWorkers(e,t){if(e.rpc_workers!==void 0){const r=e.rpc_workers;if(!Number.isInteger(r)||r<0||r>Le)throw new v(`rpc_workers must be an integer from 0 to ${Le}`,"load_error");if(e.rpc_workers>0&&!this.useMultiThread)throw new v("rpc_workers needs multi-thread, see the Cross-Origin headers in README","load_error");if(e.rpc_workers>0&&!le(t.compat))throw new v(Ee.RPC_NEEDS_ASYNC_READ,"load_error");return e.rpc_workers}return 0}autoRpcMemMax(e,t){const r=e.reduce((s,a)=>s+a.blob.size,0);if(!(r<je.autoMinSize)){if(!le(t.compat)){if(r>=an.maxFileSize)throw new v(Ee.RPC_NEEDS_ASYNC_READ,"load_error");return}return this.useMultiThread?je.mainMemMax:void 0}}startRpcWorkers(e,t,r){return d(this,null,function*(){var s;if(e<=0)return;const a=16*1024*1024,o=64,i=this.useMultiThread?this.nbThreads:0,l=[];for(let u=0;u<e;u++){const y=5001+u,b=new SharedArrayBuffer(o+2*a),h=new _e(B(R({},t),{noWebGPU:!0}),i,(s=this.config.suppressNativeLog)!=null?s:!1,this.logger());this.rpcWorkers.push(h),r.push(h),yield h.moduleInit([],{env:{},channels:[{port:y,sab:b,role:"server"}]}),yield h.rpcServe(y,Math.max(i,1)),l.push({port:y,sab:b,role:"client"})}return{env:{WLLAMA_RPC_SERVERS:l.map(u=>`127.0.0.1:${u.port}`).join(",")},channels:l}})}testBackendOps(){return d(this,arguments,function*(e=[]){var t;if(!this.pathConfig.default)throw new v('"default" is missing from pathConfig',"load_error");if(!(yield Fe()))throw new v("Multi-threading is required to run backend ops tests, but it is not supported in the current environment.");const r=new _e(this.getWorkerResources(),0,(t=this.config.suppressNativeLog)!=null?t:!1,this.logger());try{yield r.moduleInit([]);const s=yield r.wllamaStart();if(!s.success)throw new v(`Error while calling start function, result = ${s}`);const a=yield r.wllamaAction("test_backend_ops",{_name:"tbop_req",args:["test-backend-ops",...e]});return{retcode:a.retcode,success:a.success}}finally{yield r.wllamaExit()}})}_getDebugInfo(){return d(this,null,function*(){return this.checkModelLoaded(),yield this.proxy.wllamaDebug()})}jsonDecode(e){try{return JSON.parse(e)}catch{throw this.logger().error("Failed to parse JSON:",e),new v("Failed to parse model output","inference_error")}}replaceMedia(e,t){return e.map(r=>{if(r.type==="text")return r;if(!this.mediaMarker)throw new v("Media marker is undefined","inference_error");return t.push(r.data),{type:"text",text:this.mediaMarker}})}prepareMultimodalInput(e){const t=e.messages,r=[],s=[];for(const a of t)Array.isArray(a.content)?r.push(B(R({},a),{content:this.replaceMedia(a.content,s)})):r.push(a);return{params:B(R({},e),{messages:r}),files:s}}prepareEmbeddingInput(e){const t=[],r=i=>typeof i=="object"&&i!==null&&"type"in i&&(i.type==="text"||i.type==="image"),s=i=>Array.isArray(i)&&i.length>0&&i.every(r),a=i=>{if(i.some(c=>c.type==="text"&&typeof c.text!="string"))throw new v('Text input must contain a string in "text"',"inference_error");const l=this.replaceMedia(i,t).map(c=>c.text).join("");if(l.length===0)throw new v("Input content cannot be empty","inference_error");return l};let o=e;if(s(e)?o=a(e):Array.isArray(e)&&e.length>0&&e.every(s)&&(o=e.map(a)),t.length>0&&!this.supportInputModality("image"))throw new v("Image input is not supported by the loaded model","inference_error");return{input:o,files:t}}cancelRequest(e){return d(this,null,function*(){try{yield this.proxy.wllamaAction("cancel",{_name:"cncl_req",req_id:e})}catch(t){this.logger().warn("Failed to cancel request",e,t)}})}getSpeechChunks(e,t){return xe(this,null,function*(){const r=e,{speaker_ref:s,abortSignal:a}=r,o=$e(r,["speaker_ref","abortSignal"]);if(a!=null&&a.aborted)throw new ie;if(this.proxy!==t)throw new v("The model of this speech stream is not loaded anymore","inference_error");const i=this.seed!==void 0?{seed:this.seed}:{},l=yield new V(t.wllamaAction("tts",{_name:"tts__req",data_json:JSON.stringify(R(R({},i),o)),files:s?[new Uint8Array(s)]:[]}));if(!l.success)throw new v(l.message||"Model failed to start speech generation","inference_error");const c=l.req_id,u=()=>d(this,null,function*(){this.proxy===t&&(yield this.cancelRequest(c))}),y=()=>void u();a==null||a.addEventListener("abort",y,{once:!0});let b=!1;try{for(;;){if(a!=null&&a.aborted)throw new ie;const h=yield new V(t.wllamaAction("get_result",{_name:"gres_req",req_id:c}));if(a!=null&&a.aborted)throw new ie;if(b=!h.has_more,h.data_json){const f=this.jsonDecode(h.data_json);if(h.is_error)throw new v(f.message||"Unknown speech error","inference_error");yield{audio:h.data_raw.slice().buffer,sample_rate:f.sample_rate,final:f.final}}if(b)return}}finally{a==null||a.removeEventListener("abort",y),b||(yield new V(u()))}})}getSingleResult(e,t){return d(this,null,function*(){let r=!1;try{for(;;){const s=yield this.proxy.wllamaAction("get_result",{_name:"gres_req",req_id:e}),a=s.data_json;if(a&&a.length>0){if(s.is_error){const o=this.jsonDecode(a);throw new v(o.message||`Unknown ${t} error`,"inference_error")}return r=!0,this.jsonDecode(a)}if(!s.has_more){r=!0;break}}throw new v(`No ${t} result received`,"inference_error")}finally{r||(yield this.cancelRequest(e))}})}getResponse(e,t,r){return d(this,null,function*(){var s,a;let o=null,i=!1;try{for(;;){if((s=e.abortSignal)!=null&&s.aborted)throw new ie;const l=yield this.proxy.wllamaAction("get_result",{_name:"gres_req",req_id:r}),c=l.data_json;if(!c||c.length===0){if(l.has_more)continue;i=!0;break}if(c=="null")continue;let u=this.jsonDecode(c);if(o=u,l.is_error)throw this.logger().error("Model returned an error:",u),new v(u.message||"Unknown inference error","inference_error");if(t){Array.isArray(u)||(u=[u]);for(const y of u)(a=e.onData)==null||a.call(e,y),o=y}if(!l.has_more){i=!0;break}}}finally{i||(yield this.cancelRequest(r))}return o})}checkWasmVersion(e){return d(this,null,function*(){const t=s=>s==null?void 0:s.split("-").pop();if(t(e)===t(pe))return;const r=`wasm file version (${e??"unknown"}) does not match the expected version (${pe})`;if(this.config.skipVersionCheck){this.logger().warn(r);return}throw yield this.exit(),new v(`${r}. Use the wasm file from the same release, or set skipVersionCheck to ignore this error`,"version_mismatch")})}getWorkerResources(){const e={wasmPath:Te(this.pathConfig.default),compat:!1};return(me()?!gn():dt())&&(this.compat?(this.compat.wasm===Ye.wasm&&(this.logger().warn("Compatibility mode is activated, using resources from CDN. To use local resources, please refer to @wllama/wllama-compat package."),this.logger().warn("IMPORTANT: Performance will be significantly degraded in compatibility mode.")),e.wasmPath=Te(this.compat.wasm),e.jsPath=this.compat.worker,e.compat=!0):this.logger().warn("Not using compat mode, the browser does not support JSPI or wasm relaxed SIMD: WebGPU and models over 4GB are disabled")),me()&&!de()&&this.logger().warn('This version of Firefox does not support JSPI, WebGPU and models over 4GB are disabled. Consider updating it, or enabling "javascript.options.wasm_js_promise_integration" in "about:config".'),e}};_(Nn,"RPC_NEEDS_ASYNC_READ","The model does not fit in one wasm instance (4GB): rpc workers need a browser with JSPI, or the compat build (see setCompat)");var Ve=Nn;const Tt=1,It=["monday","tuesday","wednesday","thursday","friday","saturday","sunday"];function Qe(n){if(!n)return null;const e=n.split("-");if(e.length!==3||e.some(o=>!/^\s*[+-]?\d+\s*$/.test(o)))throw new Error(`not an ISO date: ${n}`);const[t,r,s]=e.map(o=>parseInt(o,10)),a=new Date(Date.UTC(2e3,r-1,s));if(a.setUTCFullYear(t),a.getUTCFullYear()!==t||a.getUTCMonth()!==r-1||a.getUTCDate()!==s||t<1||t>9999)throw new Error(`not a valid date: ${n}`);return It[(a.getUTCDay()+6)%7]+" "+n}function K(n,e){if(n===void 0)throw new Error(`fixture has no "${e}"`);return n}function Ut(n,e){const t=K(n.mode,"mode"),r=t==="7d",s=n.waiting_card;return{v:Tt,mode:t,start:r?Qe(n.start_date):null,today:Qe(n.today),shifts:K(n.shifts,"shifts").map(a=>({label:a.label===void 0?null:a.label,start:K(a.start,"shifts[].start")})),posts:K(n.posts,"posts").map(a=>K(a.name,"posts[].name")),people:K(n.people,"people").map(a=>K(a.name,"people[].name")),waiting:s===void 0?null:s,command:e}}function Ft(n,e){return JSON.stringify(Ut(n,e))}const qt="/app/assets/wllama-DBdA1zH0.wasm",Lt="/app/assets/wllama-DfQuGly7.wasm",Xe="/app/assets/pyodide-314.0.8/pyodide.mjs",jt="/app/assets/pyodide-314.0.8/pyodide.asm.mjs",Ot="/app/assets/pyodide-314.0.8/pyodide.asm.wasm",Dt="/app/assets/pyodide-314.0.8/python_stdlib.zip",Wt="/app/assets/pyodide-314.0.8/pyodide-lock.json";function Y(n){return new URL(n,self.location.href).href}function Ze(n){return Y(n).replace(/[^/]*$/,"")}function zt(){return Y(qt)}function Bt(){return Y(Lt)}function Gt(){const n=Ze(Ot);for(const[e,t]of[["pyodide.asm.mjs",jt],["pyodide.mjs",Xe]])if(Ze(t)!==n||!Y(t).endsWith("/"+e))throw new Error(`Pyodide file ${e} is not next to pyodide.asm.wasm (${Y(t)} vs ${n})`);return{module:Y(Xe),indexURL:n,stdLibURL:Y(Dt),lockFileURL:Y(Wt)}}const en="/home/pyodide/tumbleweed_planner";`${JSON.stringify(en)}${JSON.stringify(en)}`;function Ht(n){return n==null?"null":JSON.stringify(n)}const Jt=4;function Yt(n){const e=Number.isFinite(n)?Math.floor(n):1;return Math.max(1,Math.min(Jt,e-1))}const Kt=new Uint32Array([1116352408,1899447441,3049323471,3921009573,961987163,1508970993,2453635748,2870763221,3624381080,310598401,607225278,1426881987,1925078388,2162078206,2614888103,3248222580,3835390401,4022224774,264347078,604807628,770255983,1249150122,1555081692,1996064986,2554220882,2821834349,2952996808,3210313671,3336571891,3584528711,113926993,338241895,666307205,773529912,1294757372,1396182291,1695183700,1986661051,2177026350,2456956037,2730485921,2820302411,3259730800,3345764771,3516065817,3600352804,4094571909,275423344,430227734,506948616,659060556,883997877,958139571,1322822218,1537002063,1747873779,1955562222,2024104815,2227730452,2361852424,2428436474,2756734187,3204031479,3329325298]);function H(n,e){return n>>>e|n<<32-e}function Vt(){let n=1779033703,e=3144134277,t=1013904242,r=2773480762,s=1359893119,a=2600822924,o=528734635,i=1541459225;const l=new Uint8Array(64),c=new Uint32Array(64);let u=0,y=0;const b=f=>{const N=new DataView(f.buffer,f.byteOffset,64);for(let x=0;x<16;x++)c[x]=N.getUint32(x*4);for(let x=16;x<64;x++){const q=H(c[x-15],7)^H(c[x-15],18)^c[x-15]>>>3,O=H(c[x-2],17)^H(c[x-2],19)^c[x-2]>>>10;c[x]=c[x-16]+q+c[x-7]+O>>>0}let m=n,p=e,g=t,A=r,k=s,P=a,j=o,M=i;for(let x=0;x<64;x++){const q=H(k,6)^H(k,11)^H(k,25),O=(k&P^~k&j)>>>0,D=M+q+O+Kt[x]+c[x]>>>0,T=H(m,2)^H(m,13)^H(m,22),S=(m&p^m&g^p&g)>>>0,C=T+S>>>0;M=j,j=P,P=k,k=A+D>>>0,A=g,g=p,p=m,m=D+C>>>0}n=n+m>>>0,e=e+p>>>0,t=t+g>>>0,r=r+A>>>0,s=s+k>>>0,a=a+P>>>0,o=o+j>>>0,i=i+M>>>0},h=f=>{let N=0;if(u>0){const m=Math.min(64-u,f.length);l.set(f.subarray(0,m),u),u+=m,N=m,u===64&&(b(l),u=0)}for(;N+64<=f.length;)b(f.subarray(N,N+64)),N+=64;N<f.length&&(l.set(f.subarray(N),0),u=f.length-N)};return{update(f){y+=f.length,h(f)},hex(){const f=y*8,N=u<56?56-u:120-u,m=new Uint8Array(N+8);m[0]=128;const p=new DataView(m.buffer);p.setUint32(m.length-8,Math.floor(f/4294967296)),p.setUint32(m.length-4,f>>>0),h(m);const g=new Uint8Array(32),A=new DataView(g.buffer);return[n,e,t,r,s,a,o,i].forEach((k,P)=>A.setUint32(P*4,k)),[...g].map(k=>k.toString(16).padStart(2,"0")).join("")}}}async function Qt(n){const e=Vt();let t=0;for(const r of n)if(typeof r.stream=="function"){const s=r.stream().getReader();try{for(;;){const{done:a,value:o}=await s.read();if(a)break;o!=null&&o.length&&(e.update(o),t+=o.length)}}finally{s.releaseLock()}}else{const s=new Uint8Array(await r.arrayBuffer());e.update(s),t+=s.length}return{hex:e.hex(),bytes:t}}var Xt={};function Zt(){return!(typeof Worker>"u"||typeof process<"u"&&Xt.JEST_WORKER_ID)}async function er(n){if(!Zt())return Qt(n);const{hashBlobsInWorker:e}=await $n(async()=>{const{hashBlobsInWorker:t}=await import("./sha256WorkerClient-DE72IQpI.js");return{hashBlobsInWorker:t}},[]);return e(n)}function nr(n,e){return new URL(n,e).href}function tr(n){var t;const e=n??(typeof navigator>"u"?void 0:navigator);return((t=e==null?void 0:e.connection)==null?void 0:t.saveData)===!0}function rr(n,e){return e?!1:n}function sr(n,e,t,r){const s=e.some(i=>i===n),a=e.some(i=>i!==n),o=!s&&a&&(r===void 0||n===r);return o&&t?{kind:"needsDownload"}:{kind:"download",updating:o}}const An=(n,e)=>{e===void 0?console.warn(`[free-text model] ${n}`):console.warn(`[free-text model] ${n}`,e)};async function ar(n,e,t,r,s,a=An,o){let i=[];try{i=(await n.getModels()).map(u=>u.url)}catch(u){a("could not list cached models",u)}const l=sr(e,i,t,o);if(l.kind==="needsDownload")return{kind:"needsDownload"};s==null||s(l.updating);const c=await n.getModelOrDownload({url:e},{progressCallback:({loaded:u,total:y})=>r==null?void 0:r(u,y,l.updating)});return{kind:"file",updating:l.updating,model:c}}const En="tumbleweed.freeTextModelSha256";function xn(){try{return globalThis.localStorage??null}catch{return null}}function or(n){if(typeof n!="object"||n===null)return!1;const e=n;return(e.result==="verified"||e.result==="mismatch")&&typeof e.url=="string"&&typeof e.bytes=="number"&&typeof e.sha256=="string"&&typeof e.fileBytes=="number"&&typeof e.etag=="string"}function Rn(){const n=xn();if(!n)return[];try{const e=n.getItem(En);if(!e)return[];const t=JSON.parse(e);return Array.isArray(t)?t.filter(or):[]}catch{return[]}}function ir(n,e,t){const r=e.sha256.toLowerCase(),s=t.etag??"",a=Rn().find(o=>o.url===n&&o.bytes===e.bytes&&o.sha256===r&&o.fileBytes===t.size&&o.etag===s);return(a==null?void 0:a.result)??null}function lr(n,e,t,r){const s=xn();if(!s)return;const a=e.sha256.toLowerCase(),o=t.etag??"",i=Rn().filter(l=>!(l.url===n&&l.fileBytes===t.size&&l.etag===o));i.push({url:n,bytes:e.bytes,sha256:a,fileBytes:t.size,etag:o,result:r});try{s.setItem(En,JSON.stringify(i))}catch{}}function cr(n=2e3){return new Promise(e=>{const t=globalThis.requestIdleCallback;if(typeof t=="function"){t(()=>e(),{timeout:n});return}setTimeout(e,0)})}async function dr(n,e,t,r,s=An){if(e!==r.url||t.url!==e)return;const a=ir(e,r,t);if(a==="mismatch"){s("kept older cached models; the download does not match the release");return}let o;try{o=await n.getModels({includeInvalid:!0})}catch(l){s("could not list cached models",l);return}const i=o.filter(l=>l.url!==e);if(i.length!==0){if(t.size!==r.bytes){s("kept older cached models; the download size does not match the release");return}if(a!=="verified"){await cr();let l;try{l=await er(await t.open())}catch(u){s("kept older cached models; the download could not be checked",u);return}const c=l.bytes===r.bytes&&l.hex===r.sha256.toLowerCase();if(lr(e,r,t,c?"verified":"mismatch"),!c){s("kept older cached models; the download does not match the release");return}}for(const l of i)try{await l.remove()}catch(c){s(`could not remove cached model ${l.url}`,c)}}}function ur(n){return new Worker("/app/assets/plannerWorker-BxcUj1cw.js",{type:"module",name:n==null?void 0:n.name})}const fr=`Turn the command into forms JSON for this roster. The input is JSON with the roster, any card waiting for a reply, and the command. Output JSON only.
`,hr=`{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "title": "Forms (contract version 1.5: label guide plus contract-v1.md, contract-v1.1.md, contract-v1.2.md (the version 1.2 settings) and contract-v1.5.md)",
  "type": "object",
  "required": [
    "forms"
  ],
  "additionalProperties": false,
  "properties": {
    "forms": {
      "type": "array",
      "items": {
        "oneOf": [
          {
            "type": "object",
            "required": [
              "form",
              "who",
              "where"
            ],
            "additionalProperties": false,
            "properties": {
              "form": {
                "const": "assign"
              },
              "who": {
                "type": "array",
                "items": {
                  "oneOf": [
                    {
                      "$ref": "#/$defs/ref"
                    },
                    {
                      "$ref": "#/$defs/group"
                    }
                  ]
                }
              },
              "where": {
                "type": "array",
                "items": {
                  "$ref": "#/$defs/ref"
                },
                "minItems": 1
              },
              "when": {
                "type": "array",
                "items": {
                  "$ref": "#/$defs/any_window"
                }
              },
              "except": {
                "type": "array",
                "items": {
                  "$ref": "#/$defs/any_window"
                }
              }
            }
          },
          {
            "type": "object",
            "required": [
              "form",
              "who"
            ],
            "additionalProperties": false,
            "properties": {
              "form": {
                "const": "unassign"
              },
              "who": {
                "type": "array",
                "items": {
                  "oneOf": [
                    {
                      "$ref": "#/$defs/ref"
                    },
                    {
                      "$ref": "#/$defs/group"
                    }
                  ]
                }
              },
              "where": {
                "type": "array",
                "items": {
                  "$ref": "#/$defs/ref"
                }
              },
              "when": {
                "type": "array",
                "items": {
                  "$ref": "#/$defs/any_window"
                }
              },
              "except": {
                "type": "array",
                "items": {
                  "$ref": "#/$defs/any_window"
                }
              }
            }
          },
          {
            "type": "object",
            "required": [
              "form",
              "who"
            ],
            "additionalProperties": false,
            "properties": {
              "form": {
                "const": "swap"
              },
              "who": {
                "type": "array",
                "items": {
                  "$ref": "#/$defs/ref"
                },
                "minItems": 2,
                "maxItems": 2
              },
              "where": {
                "type": "array",
                "items": {
                  "$ref": "#/$defs/ref"
                }
              },
              "when": {
                "type": "array",
                "items": {
                  "$ref": "#/$defs/any_window"
                }
              }
            }
          },
          {
            "type": "object",
            "required": [
              "form",
              "who",
              "with"
            ],
            "additionalProperties": false,
            "properties": {
              "form": {
                "const": "replace"
              },
              "who": {
                "type": "array",
                "items": {
                  "$ref": "#/$defs/ref"
                },
                "minItems": 1,
                "maxItems": 1
              },
              "with": {
                "type": "array",
                "items": {
                  "$ref": "#/$defs/ref"
                },
                "minItems": 1,
                "maxItems": 1
              },
              "where": {
                "type": "array",
                "items": {
                  "$ref": "#/$defs/ref"
                }
              },
              "when": {
                "type": "array",
                "items": {
                  "$ref": "#/$defs/any_window"
                }
              },
              "except": {
                "type": "array",
                "items": {
                  "$ref": "#/$defs/any_window"
                }
              }
            },
            "description": "\`with\` takes over the shifts \`who\` holds (contract-v1.md section 4)"
          },
          {
            "type": "object",
            "required": [
              "form",
              "name",
              "store_as"
            ],
            "additionalProperties": false,
            "properties": {
              "form": {
                "const": "add_person"
              },
              "name": {
                "$ref": "#/$defs/ref"
              },
              "store_as": {
                "type": "string"
              }
            }
          },
          {
            "type": "object",
            "required": [
              "form",
              "name",
              "store_as"
            ],
            "additionalProperties": false,
            "properties": {
              "form": {
                "const": "ensure_person"
              },
              "name": {
                "$ref": "#/$defs/ref"
              },
              "store_as": {
                "type": "string"
              }
            }
          },
          {
            "type": "object",
            "required": [
              "form",
              "name"
            ],
            "additionalProperties": false,
            "properties": {
              "form": {
                "const": "remove_person"
              },
              "name": {
                "$ref": "#/$defs/ref"
              }
            }
          },
          {
            "type": "object",
            "required": [
              "form",
              "name",
              "store_as"
            ],
            "additionalProperties": false,
            "properties": {
              "form": {
                "const": "add_post"
              },
              "name": {
                "$ref": "#/$defs/ref"
              },
              "store_as": {
                "type": "string"
              }
            }
          },
          {
            "type": "object",
            "required": [
              "form",
              "name"
            ],
            "additionalProperties": false,
            "properties": {
              "form": {
                "const": "remove_post"
              },
              "name": {
                "$ref": "#/$defs/ref"
              }
            }
          },
          {
            "type": "object",
            "required": [
              "form",
              "name",
              "store_as"
            ],
            "additionalProperties": false,
            "properties": {
              "form": {
                "const": "rename"
              },
              "name": {
                "$ref": "#/$defs/ref"
              },
              "store_as": {
                "type": "string"
              }
            },
            "description": "a new name for a person or post already on the roster (contract-v1.5.md section 1); the planner looks the name up"
          },
          {
            "type": "object",
            "required": [
              "form",
              "who"
            ],
            "additionalProperties": false,
            "properties": {
              "form": {
                "const": "cant_work"
              },
              "who": {
                "type": "array",
                "items": {
                  "oneOf": [
                    {
                      "$ref": "#/$defs/ref"
                    },
                    {
                      "$ref": "#/$defs/group"
                    }
                  ]
                }
              },
              "when": {
                "type": "array",
                "items": {
                  "$ref": "#/$defs/any_window"
                }
              },
              "except": {
                "type": "array",
                "items": {
                  "$ref": "#/$defs/any_window"
                }
              }
            }
          },
          {
            "type": "object",
            "required": [
              "form",
              "who"
            ],
            "additionalProperties": false,
            "properties": {
              "form": {
                "const": "only_work"
              },
              "who": {
                "type": "array",
                "items": {
                  "oneOf": [
                    {
                      "$ref": "#/$defs/ref"
                    },
                    {
                      "$ref": "#/$defs/group"
                    }
                  ]
                }
              },
              "when": {
                "type": "array",
                "items": {
                  "$ref": "#/$defs/any_window"
                }
              },
              "except": {
                "type": "array",
                "items": {
                  "$ref": "#/$defs/any_window"
                }
              }
            },
            "description": "the times the person can work (contract-v1.md section 3)"
          },
          {
            "type": "object",
            "required": [
              "form",
              "who",
              "where"
            ],
            "additionalProperties": false,
            "properties": {
              "form": {
                "const": "cant_do"
              },
              "who": {
                "type": "array",
                "items": {
                  "oneOf": [
                    {
                      "$ref": "#/$defs/ref"
                    },
                    {
                      "$ref": "#/$defs/group"
                    }
                  ]
                }
              },
              "where": {
                "type": "array",
                "items": {
                  "$ref": "#/$defs/ref"
                },
                "minItems": 1
              },
              "when": {
                "type": "array",
                "items": {
                  "$ref": "#/$defs/any_window"
                }
              },
              "except": {
                "type": "array",
                "items": {
                  "$ref": "#/$defs/any_window"
                }
              }
            },
            "description": "a \`when\` / \`except\` limiting the rule to part of the period is refused by the planner (scoped_post_rule, contract-v1.1.md section 1)"
          },
          {
            "type": "object",
            "required": [
              "form",
              "who",
              "where"
            ],
            "additionalProperties": false,
            "properties": {
              "form": {
                "const": "only_do"
              },
              "who": {
                "type": "array",
                "items": {
                  "oneOf": [
                    {
                      "$ref": "#/$defs/ref"
                    },
                    {
                      "$ref": "#/$defs/group"
                    }
                  ]
                }
              },
              "where": {
                "type": "array",
                "items": {
                  "$ref": "#/$defs/ref"
                },
                "minItems": 1
              },
              "when": {
                "type": "array",
                "items": {
                  "$ref": "#/$defs/any_window"
                }
              },
              "except": {
                "type": "array",
                "items": {
                  "$ref": "#/$defs/any_window"
                }
              }
            },
            "description": "a \`when\` / \`except\` limiting the rule to part of the period is refused by the planner (scoped_post_rule, contract-v1.1.md section 1)"
          },
          {
            "type": "object",
            "required": [
              "form",
              "who"
            ],
            "additionalProperties": false,
            "properties": {
              "form": {
                "const": "lift_rule"
              },
              "who": {
                "type": "array",
                "items": {
                  "oneOf": [
                    {
                      "$ref": "#/$defs/ref"
                    },
                    {
                      "$ref": "#/$defs/group"
                    }
                  ]
                }
              },
              "where": {
                "type": "array",
                "items": {
                  "$ref": "#/$defs/ref"
                }
              },
              "when": {
                "type": "array",
                "items": {
                  "$ref": "#/$defs/any_window"
                }
              }
            }
          },
          {
            "type": "object",
            "required": [
              "form",
              "kind"
            ],
            "additionalProperties": false,
            "properties": {
              "form": {
                "const": "query"
              },
              "kind": {
                "enum": [
                  "who_is_on",
                  "shifts_of",
                  "who_is_free",
                  "workload"
                ]
              },
              "rank": {
                "enum": [
                  "most",
                  "fewest",
                  "both",
                  "all"
                ]
              },
              "who": {
                "type": "array",
                "items": {
                  "oneOf": [
                    {
                      "$ref": "#/$defs/ref"
                    },
                    {
                      "$ref": "#/$defs/group"
                    }
                  ]
                }
              },
              "where": {
                "type": "array",
                "items": {
                  "$ref": "#/$defs/ref"
                }
              },
              "when": {
                "type": "array",
                "items": {
                  "$ref": "#/$defs/any_window"
                }
              }
            },
            "description": "\`rank\` only with kind \`workload\`, and required there; \`who\` never with \`workload\` (contract-v1.5.md section 2; checked by validate.py)"
          },
          {
            "type": "object",
            "required": [
              "form",
              "said",
              "why"
            ],
            "additionalProperties": false,
            "properties": {
              "form": {
                "const": "clarify"
              },
              "said": {
                "type": "string"
              },
              "why": {
                "enum": [
                  "person_or_post",
                  "remove_scope",
                  "pairing",
                  "no_referent",
                  "contradiction",
                  "time_unplaceable",
                  "which_action"
                ]
              },
              "choices": {
                "type": "array",
                "items": {
                  "type": "string"
                }
              },
              "who": {
                "type": "array",
                "items": {
                  "oneOf": [
                    {
                      "$ref": "#/$defs/ref"
                    },
                    {
                      "$ref": "#/$defs/group"
                    }
                  ]
                }
              },
              "where": {
                "type": "array",
                "items": {
                  "$ref": "#/$defs/ref"
                }
              },
              "when": {
                "type": "array",
                "items": {
                  "$ref": "#/$defs/any_window"
                }
              },
              "except": {
                "type": "array",
                "items": {
                  "$ref": "#/$defs/any_window"
                }
              }
            },
            "description": "who / where (required) / when / except only for why = pairing"
          },
          {
            "type": "object",
            "required": [
              "form",
              "said",
              "why"
            ],
            "additionalProperties": false,
            "properties": {
              "form": {
                "const": "not_supported"
              },
              "said": {
                "type": "string"
              },
              "why": {
                "enum": [
                  "custom_shift",
                  "scoped_post_rule",
                  "outside_period",
                  "move",
                  "condition",
                  "other",
                  "scoped_setting"
                ],
                "description": "\`scoped_setting\`: a setting or whole-roster action for one person, post, day or part of the day (contract-v1.2.md)"
              }
            }
          },
          {
            "type": "object",
            "required": [
              "form",
              "start"
            ],
            "additionalProperties": false,
            "properties": {
              "form": {
                "const": "set_hours"
              },
              "start": {
                "$ref": "#/$defs/hours_end"
              },
              "end": {
                "$ref": "#/$defs/hours_end"
              }
            },
            "description": "contract-v1.2.md section 1: the roster's hours. Four shapes: start (and end), end only, longer, shorter; longer / shorter never with start / end"
          },
          {
            "type": "object",
            "required": [
              "form",
              "end"
            ],
            "additionalProperties": false,
            "properties": {
              "form": {
                "const": "set_hours"
              },
              "end": {
                "$ref": "#/$defs/hours_end"
              }
            }
          },
          {
            "type": "object",
            "required": [
              "form",
              "longer"
            ],
            "additionalProperties": false,
            "properties": {
              "form": {
                "const": "set_hours"
              },
              "longer": {
                "$ref": "#/$defs/amount"
              }
            },
            "description": "which end moves was not said: the planner asks which_end"
          },
          {
            "type": "object",
            "required": [
              "form",
              "shorter"
            ],
            "additionalProperties": false,
            "properties": {
              "form": {
                "const": "set_hours"
              },
              "shorter": {
                "$ref": "#/$defs/amount"
              }
            },
            "description": "which end moves was not said: the planner asks which_end"
          },
          {
            "type": "object",
            "required": [
              "form",
              "count"
            ],
            "additionalProperties": false,
            "properties": {
              "form": {
                "const": "set_shifts"
              },
              "count": {
                "type": "integer"
              },
              "length": {
                "$ref": "#/$defs/amount"
              },
              "max_length": {
                "$ref": "#/$defs/amount"
              },
              "min_length": {
                "$ref": "#/$defs/amount"
              },
              "min_break": {
                "$ref": "#/$defs/amount"
              },
              "max_shifts_each": {
                "type": "integer"
              },
              "max_hours_each": {
                "$ref": "#/$defs/amount"
              }
            },
            "description": "contract-v1.2.md section 2: one goal for how the day is cut. A number (one or more of count .. max_hours_each; one shape per first key present), a direction (goal, by, max) or a feeling (feel, max); never two kinds in one form"
          },
          {
            "type": "object",
            "required": [
              "form",
              "length"
            ],
            "additionalProperties": false,
            "properties": {
              "form": {
                "const": "set_shifts"
              },
              "length": {
                "$ref": "#/$defs/amount"
              },
              "max_length": {
                "$ref": "#/$defs/amount"
              },
              "min_length": {
                "$ref": "#/$defs/amount"
              },
              "min_break": {
                "$ref": "#/$defs/amount"
              },
              "max_shifts_each": {
                "type": "integer"
              },
              "max_hours_each": {
                "$ref": "#/$defs/amount"
              }
            }
          },
          {
            "type": "object",
            "required": [
              "form",
              "max_length"
            ],
            "additionalProperties": false,
            "properties": {
              "form": {
                "const": "set_shifts"
              },
              "max_length": {
                "$ref": "#/$defs/amount"
              },
              "min_length": {
                "$ref": "#/$defs/amount"
              },
              "min_break": {
                "$ref": "#/$defs/amount"
              },
              "max_shifts_each": {
                "type": "integer"
              },
              "max_hours_each": {
                "$ref": "#/$defs/amount"
              }
            }
          },
          {
            "type": "object",
            "required": [
              "form",
              "min_length"
            ],
            "additionalProperties": false,
            "properties": {
              "form": {
                "const": "set_shifts"
              },
              "min_length": {
                "$ref": "#/$defs/amount"
              },
              "min_break": {
                "$ref": "#/$defs/amount"
              },
              "max_shifts_each": {
                "type": "integer"
              },
              "max_hours_each": {
                "$ref": "#/$defs/amount"
              }
            }
          },
          {
            "type": "object",
            "required": [
              "form",
              "min_break"
            ],
            "additionalProperties": false,
            "properties": {
              "form": {
                "const": "set_shifts"
              },
              "min_break": {
                "$ref": "#/$defs/amount"
              },
              "max_shifts_each": {
                "type": "integer"
              },
              "max_hours_each": {
                "$ref": "#/$defs/amount"
              }
            }
          },
          {
            "type": "object",
            "required": [
              "form",
              "max_shifts_each"
            ],
            "additionalProperties": false,
            "properties": {
              "form": {
                "const": "set_shifts"
              },
              "max_shifts_each": {
                "type": "integer"
              },
              "max_hours_each": {
                "$ref": "#/$defs/amount"
              }
            }
          },
          {
            "type": "object",
            "required": [
              "form",
              "max_hours_each"
            ],
            "additionalProperties": false,
            "properties": {
              "form": {
                "const": "set_shifts"
              },
              "max_hours_each": {
                "$ref": "#/$defs/amount"
              }
            }
          },
          {
            "type": "object",
            "required": [
              "form",
              "goal"
            ],
            "additionalProperties": false,
            "properties": {
              "form": {
                "const": "set_shifts"
              },
              "goal": {
                "enum": [
                  "more",
                  "fewer"
                ]
              },
              "by": {
                "type": "integer"
              },
              "max": {
                "const": true
              }
            },
            "description": "a direction: \`by\` only when a number of shifts was said, \`max\` only true"
          },
          {
            "type": "object",
            "required": [
              "form",
              "feel"
            ],
            "additionalProperties": false,
            "properties": {
              "form": {
                "const": "set_shifts"
              },
              "feel": {
                "enum": [
                  "easier",
                  "harder",
                  "looser",
                  "tighter"
                ]
              },
              "max": {
                "const": true
              }
            },
            "description": "a feeling: \`max\` only true"
          },
          {
            "type": "object",
            "required": [
              "form"
            ],
            "additionalProperties": false,
            "properties": {
              "form": {
                "const": "fill_roster"
              }
            },
            "description": "contract-v1.2.md section 3: the whole roster, no fields"
          },
          {
            "type": "object",
            "required": [
              "form"
            ],
            "additionalProperties": false,
            "properties": {
              "form": {
                "const": "clear_roster"
              }
            },
            "description": "contract-v1.2.md section 3: the whole roster, no fields"
          }
        ]
      }
    },
    "about_card": {
      "enum": [
        "edit",
        "new"
      ],
      "description": "only while a card waits; required then unless every form is a query"
    }
  },
  "$defs": {
    "ref": {
      "type": "object",
      "required": [
        "said"
      ],
      "additionalProperties": false,
      "properties": {
        "said": {
          "type": "string",
          "minLength": 1
        },
        "id": {
          "type": "string"
        },
        "same_as": {
          "type": "string"
        }
      },
      "not": {
        "required": [
          "id",
          "same_as"
        ]
      }
    },
    "group": {
      "type": "object",
      "required": [
        "group"
      ],
      "additionalProperties": false,
      "properties": {
        "group": {
          "const": "all"
        },
        "except": {
          "type": "array",
          "items": {
            "$ref": "#/$defs/ref"
          }
        }
      }
    },
    "any_window": {
      "oneOf": [
        {
          "$ref": "#/$defs/window"
        },
        {
          "$ref": "#/$defs/stretch"
        }
      ],
      "description": "a window is the version 0 shape or one stretch across days, never both sets of keys"
    },
    "window": {
      "type": "object",
      "required": [
        "days",
        "shifts"
      ],
      "additionalProperties": false,
      "properties": {
        "days": {
          "oneOf": [
            {
              "const": "all"
            },
            {
              "type": "array",
              "minItems": 1,
              "items": {
                "oneOf": [
                  {
                    "enum": [
                      "sunday",
                      "monday",
                      "tuesday",
                      "wednesday",
                      "thursday",
                      "friday",
                      "saturday"
                    ]
                  },
                  {
                    "enum": [
                      "all",
                      "today",
                      "tomorrow",
                      "tonight",
                      "weekdays",
                      "weekend",
                      "day_after_tomorrow",
                      "outside"
                    ],
                    "description": "\`outside\`: a time the period does not contain; \`day_after_tomorrow\` (contract-v1.1.md sections 2 and 4)"
                  },
                  {
                    "$ref": "#/$defs/day_range"
                  }
                ]
              }
            }
          ]
        },
        "shifts": {
          "oneOf": [
            {
              "const": "all"
            },
            {
              "type": "array",
              "minItems": 1,
              "items": {
                "type": "string",
                "description": "a shift label of the roster, a start HH:MM, or all"
              }
            }
          ]
        },
        "from": {
          "oneOf": [
            {
              "type": "string",
              "pattern": "^([01][0-9]|2[0-3]):[0-5][0-9]$"
            },
            {
              "type": "null"
            }
          ]
        },
        "until": {
          "oneOf": [
            {
              "type": "string",
              "pattern": "^(([01][0-9]|2[0-3]):[0-5][0-9]|24:00)$"
            },
            {
              "type": "null"
            }
          ],
          "description": "00:00 or 24:00 is the end of the day (contract-v1.md section 6)"
        }
      },
      "description": "a version 0 window: days (single days and ranges), shifts, from, until"
    },
    "day_range": {
      "type": "object",
      "required": [
        "from",
        "to"
      ],
      "additionalProperties": false,
      "properties": {
        "from": {
          "enum": [
            "sunday",
            "monday",
            "tuesday",
            "wednesday",
            "thursday",
            "friday",
            "saturday",
            "today",
            "tomorrow"
          ]
        },
        "to": {
          "enum": [
            "sunday",
            "monday",
            "tuesday",
            "wednesday",
            "thursday",
            "friday",
            "saturday",
            "today",
            "tomorrow",
            "end"
          ]
        }
      },
      "description": "a range of days, both ends included; \`end\` is the last day of the period (contract-v1.md section 1)"
    },
    "stretch": {
      "type": "object",
      "required": [
        "start",
        "end"
      ],
      "additionalProperties": false,
      "properties": {
        "start": {
          "type": "object",
          "required": [
            "day"
          ],
          "additionalProperties": false,
          "properties": {
            "day": {
              "enum": [
                "sunday",
                "monday",
                "tuesday",
                "wednesday",
                "thursday",
                "friday",
                "saturday",
                "today",
                "tomorrow"
              ]
            },
            "at": {
              "oneOf": [
                {
                  "type": "string",
                  "pattern": "^(([01][0-9]|2[0-3]):[0-5][0-9]|[^:]+)$"
                },
                {
                  "type": "null"
                }
              ],
              "description": "a clock time HH:MM, a shift word of the roster, or null"
            }
          }
        },
        "end": {
          "type": "object",
          "required": [
            "day"
          ],
          "additionalProperties": false,
          "properties": {
            "day": {
              "enum": [
                "sunday",
                "monday",
                "tuesday",
                "wednesday",
                "thursday",
                "friday",
                "saturday",
                "today",
                "tomorrow",
                "end"
              ]
            },
            "at": {
              "oneOf": [
                {
                  "type": "string",
                  "pattern": "^(([01][0-9]|2[0-3]):[0-5][0-9]|[^:]+)$"
                },
                {
                  "type": "null"
                }
              ],
              "description": "a clock time HH:MM, a shift word of the roster, or null"
            }
          }
        }
      },
      "description": "one continuous stretch across days (contract-v1.md section 2)"
    },
    "clock": {
      "type": "string",
      "pattern": "^([01][0-9]|2[0-3]):[0-5][0-9]$",
      "description": "a clock time HH:MM (24-hour)"
    },
    "amount": {
      "type": "string",
      "pattern": "^(00:(0[1-9]|[1-5][0-9])|(0[1-9]|1[0-9]|2[0-3]):[0-5][0-9])$",
      "description": "an amount of time HH:MM, more than zero (two hours 02:00, half an hour 00:30)"
    },
    "hours_end": {
      "oneOf": [
        {
          "$ref": "#/$defs/clock"
        },
        {
          "type": "object",
          "required": [
            "bare"
          ],
          "additionalProperties": false,
          "properties": {
            "bare": {
              "type": "string",
              "pattern": "^(0[1-9]|1[0-2]):[0-5][0-9]$",
              "description": "a 12-hour time whose half of the day was not said (hour 01 to 12); code downstream resolves it"
            }
          }
        },
        {
          "type": "object",
          "required": [
            "earlier"
          ],
          "additionalProperties": false,
          "properties": {
            "earlier": {
              "$ref": "#/$defs/amount"
            }
          }
        },
        {
          "type": "object",
          "required": [
            "later"
          ],
          "additionalProperties": false,
          "properties": {
            "later": {
              "$ref": "#/$defs/amount"
            }
          }
        }
      ],
      "description": "start / end of set_hours: a clock time HH:MM, {\\"bare\\": HH:MM} (a 12-hour time, half of the day not said), or one move {earlier | later: amount} (contract-v1.2.md section 1)"
    }
  },
  "description": "Not expressible here and checked by validate.py: an id is unique; same_as points to an earlier id (in the order name, who, with, where). Also checked there: count, max_shifts_each and by are 1 or more."
}
`,te={seed:42,temperature:0,maxTokens:600,contextSizes:[8192,4096]},mr=JSON.parse(hr);function pr(n,e){return[{role:"system",content:fr},{role:"user",content:Ft(n,e)}]}function nn(n){return n instanceof Error?n.message:String(n)}function _r(n,e){const t=(r,s)=>{const a=`${r} ${s.map(o=>typeof o=="string"?o:JSON.stringify(o)).join(" ")}`;e(a),n.push(a),n.length>400&&n.splice(0,n.length-400)};return{debug:(...r)=>t("debug",r),log:(...r)=>t("log",r),warn:(...r)=>{t("warn",r),console.warn("[free-text model]",...r)},error:(...r)=>{t("error",r),console.error("[free-text model]",...r)}}}function gr(){const n=new ur;let e=1;const t=new Map;let r;const s=new Promise((a,o)=>r={resolve:a,reject:o});return n.onmessage=a=>{const o=a.data;if(o.type==="ready")r.resolve();else if(o.type==="failed")r.reject(new Error(`planner did not start: ${o.message}`));else if(o.type==="result"){const i=t.get(o.id);if(t.delete(o.id),!i)return;o.ok?i.resolve(o.text):i.reject(new Error(`planner error: ${o.error}`))}},n.onerror=a=>{const o=new Error(`planner worker failed: ${a.message||"unknown error"}`);r.reject(o);for(const i of t.values())i.reject(o);t.clear()},n.postMessage({type:"init",urls:Gt()}),{ready:s,plan(a,o,i){const l=e++;return new Promise((c,u)=>{t.set(l,{resolve:c,reject:u}),n.postMessage({type:"plan",id:l,fixture:a,forms:o,answers:i})})},terminate(){n.terminate();const a=new Error("engine disposed");for(const o of t.values())o.reject(a);t.clear()}}}async function yr(){const n=navigator.gpu;if(!n)return null;try{const e=await n.requestAdapter();if(!e)return null;const t=e.info??{};return[t.vendor,t.architecture,t.description].filter(Boolean).join(" ")}catch{return null}}function wr(n){return typeof n=="object"&&n!==null&&!Array.isArray(n)&&Array.isArray(n.forms)}function kr(n){let e={phase:"idle"};const t=new Set;let r=null,s=null,a=null,o=null,i=0,l=Promise.resolve();const c=[];let u=[];const y=m=>{/model buffer size/.test(m)&&u.push(m)},b=m=>{e=m;for(const p of[...t])try{p(m)}catch(g){console.error(g)}},h=()=>{if(e.phase!=="ready"||!s||!a)throw new Error(`free-text engine is not ready (${e.phase})`);return{model:s,plan:a}};async function f(m,p=!1){var L,F,$;const g=()=>m!==i,A=nr(n.modelUrl,self.location.href),k=new Ve({default:zt()},{logger:_r(c,y),allowOffline:!0,parallelDownloads:1});k.setCompat({wasm:Bt()}),s=k;let P=null;const j=await ar(k.modelManager,A,rr(tr(),p),(w,I,U)=>{g()||b({phase:"downloading",loadedBytes:w,totalBytes:I>0?I:null,...U?{updating:!0}:{}})},w=>{P=gr(),P.ready.catch(()=>{}),a=P,!g()&&b({phase:"downloading",loadedBytes:0,totalBytes:null,...w?{updating:!0}:{}})},void 0,ae.url);if(g())return;if(j.kind==="needsDownload"){if(s===k&&(s=null,await k.exit().catch(()=>{})),g())return;r=null,b({phase:"needsDownload"});return}const M=j.model;if(!P)throw new Error("planner did not start");if(g())return;b({phase:"starting"});const x=new URLSearchParams(self.location.search).get("gpu"),q=navigator,O=((L=q.userAgentData)==null?void 0:L.mobile)??/Android|iPhone|iPad|iPod/i.test(q.userAgent??""),T=x==="0"||O&&x!=="1"?null:await yr();let S=null,C=0;for(const w of te.contextSizes)try{u=[],await k.loadModel(M,{n_ctx:w,n_parallel:1,kv_unified:!1,seed:te.seed,reasoning:!1,...T!==null?{}:{n_gpu_layers:0,n_threads:Yt(navigator.hardwareConcurrency)}}),C=w;break}catch(I){S=I,console.warn(`[free-text model] could not load with context ${w}: ${nn(I)}`),await k.exit().catch(()=>{})}if(!C)throw S??new Error("model did not load");if(await P.ready,g())return;const W=u.some(w=>!/\bCPU(_\w+)? +model buffer size/.test(w));if(o={backend:W?"webgpu":"wasm",...W&&T?{gpu:T}:{},multiThread:k.isMultithread(),threads:k.getNumThreads(),nCtx:C,llamaCpp:Ve.getLibllamaVersion()},b({phase:"ready"}),!g())try{const w={url:M.url,size:M.size,etag:(($=(F=M.files[0])==null?void 0:F.metadata)==null?void 0:$.etag)??"",open:()=>M.open(),remove:()=>M.remove()};await dr(k.modelManager,A,w,{url:ae.url,bytes:ae.bytes,sha256:ae.sha256})}catch(w){console.warn("[free-text model] could not remove old cached models",w)}}return Object.assign({status:()=>e,subscribe(m){return t.add(m),()=>t.delete(m)},load(m){if(e.phase==="ready")return Promise.resolve();if(r)return r;const p=i;return r=f(p,(m==null?void 0:m.ignoreSaveData)===!0).catch(async g=>{if(p!==i)return;const A=nn(g);a==null||a.terminate(),a=null,await(s==null?void 0:s.exit().catch(()=>{})),s=null,r=null,b({phase:"error",message:A})}),r},parse(m,p){let g,A;try{g=h(),A=pr(m,p)}catch(j){return Promise.reject(j)}const k=async()=>{var T,S,C,W,L;const j=performance.now(),M=await g.model.createChatCompletion({messages:A,temperature:te.temperature,seed:te.seed,max_tokens:te.maxTokens,response_format:{type:"json_schema",json_schema:{name:"forms",schema:mr,strict:!0}},cache_prompt:!0}),x=performance.now()-j,q=M.choices[0],O=((T=q==null?void 0:q.message)==null?void 0:T.content)??"";let D=null;try{const F=JSON.parse(O);D=wr(F)?F:null}catch{D=null}return{raw:O,forms:D,ms:x,finishReason:(q==null?void 0:q.finish_reason)??null,promptTokens:(S=M.usage)==null?void 0:S.prompt_tokens,cachedTokens:(W=(C=M.usage)==null?void 0:C.prompt_tokens_details)==null?void 0:W.cached_tokens,outputTokens:(L=M.usage)==null?void 0:L.completion_tokens}},P=l.then(k,k);return l=P.catch(()=>{}),P},async plan(m,p,g){const{plan:A}=h(),k=await A.plan(JSON.stringify(m),JSON.stringify(p),Ht(g));return JSON.parse(k)},async dispose(){i++,r=null,o=null,a==null||a.terminate(),a=null;const m=s;s=null,await(m==null?void 0:m.exit().catch(()=>{})),b({phase:"idle"})},info:()=>o},{nativeLog:()=>[...c]})}export{te as MODEL_SETTINGS,pr as chatMessages,kr as createFreeTextEngine};
