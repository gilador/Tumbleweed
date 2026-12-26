import{a as En,m as xn,l as Rn,b as $n,r as se,e as Pn,c as Cn,d as Tn}from"./ChatPanel-BwK38lQ1.js";import"./index-BVnICXho.js";var In=Object.defineProperty,Fn=Object.defineProperties,Un=Object.getOwnPropertyDescriptors,le=Object.getOwnPropertySymbols,tn=Object.prototype.hasOwnProperty,rn=Object.prototype.propertyIsEnumerable,ke=(n,e)=>(e=Symbol[n])?e:Symbol.for("Symbol."+n),qn=Math.pow,Me=(n,e,r)=>e in n?In(n,e,{enumerable:!0,configurable:!0,writable:!0,value:r}):n[e]=r,A=(n,e)=>{for(var r in e||(e={}))tn.call(e,r)&&Me(n,r,e[r]);if(le)for(var r of le(e))rn.call(e,r)&&Me(n,r,e[r]);return n},B=(n,e)=>Fn(n,Un(e)),Re=(n,e)=>{var r={};for(var t in n)tn.call(n,t)&&e.indexOf(t)<0&&(r[t]=n[t]);if(n!=null&&le)for(var t of le(n))e.indexOf(t)<0&&rn.call(n,t)&&(r[t]=n[t]);return r},p=(n,e,r)=>Me(n,typeof e!="symbol"?e+"":e,r),d=(n,e,r)=>new Promise((t,a)=>{var s=l=>{try{i(r.next(l))}catch(c){a(c)}},o=l=>{try{i(r.throw(l))}catch(c){a(c)}},i=l=>l.done?t(l.value):Promise.resolve(l.value).then(s,o);i((r=r.apply(n,e)).next())}),K=function(n,e){this[0]=n,this[1]=e},Ee=(n,e,r)=>{var t=(o,i,l,c)=>{try{var f=r[o](i),_=(i=f.value)instanceof K,v=f.done;Promise.resolve(_?i[0]:i).then(u=>_?t(o==="return"?o:"next",i[1]?{done:u.done,value:u.value}:u,l,c):l({value:u,done:v})).catch(u=>t("throw",u,l,c))}catch(u){c(u)}},a=o=>s[o]=i=>new Promise((l,c)=>t(o,i,l,c)),s={};return r=r.apply(n,e),s[ke("asyncIterator")]=()=>s,a("next"),a("throw"),a("return"),s},sn=(n,e,r)=>(e=n[ke("asyncIterator")])?e.call(n):(n=n[ke("iterator")](),e={},r=(t,a)=>(a=n[t])&&(e[t]=s=>new Promise((o,i,l)=>(s=a.call(n,s),l=s.done,Promise.resolve(s.value).then(c=>o({value:c,done:l}),i)))),r("next"),r("return"),e),an={maxFileSize:4*1024*1024*1024-1,shardSize:2*1024*1024*1024},on=1179993927,ln="general.alignment",jn="split.no",cn="split.count",Ln="split.tensors.count",On={0:1,1:1,2:2,3:2,4:4,5:4,6:4,7:1,10:8,11:8,12:8},dn=class extends Error{},Dn=class{constructor(n){this.bytes=n,p(this,"pos",0),p(this,"view"),this.view=new DataView(n.buffer,n.byteOffset,n.byteLength)}need(n){if(this.pos+n>this.bytes.byteLength)throw new dn}u32(){this.need(4);const n=this.view.getUint32(this.pos,!0);return this.pos+=4,n}u16(){this.need(2);const n=this.view.getUint16(this.pos,!0);return this.pos+=2,n}u64(){this.need(8);const n=Number(this.view.getBigUint64(this.pos,!0));return this.pos+=8,n}skip(n){this.need(n),this.pos+=n}str(){const n=this.u64();this.need(n);const e=new TextDecoder().decode(this.bytes.subarray(this.pos,this.pos+n));return this.pos+=n,e}skipValue(n){if(n===8)this.skip(this.u64());else if(n===9){const e=this.u32(),r=this.u64();if(e===8||e===9)for(let t=0;t<r;t++)this.skipValue(e);else this.skip(r*this.typeSize(e))}else this.skip(this.typeSize(n))}slice(n){return this.bytes.slice(n,this.pos)}typeSize(n){const e=On[n];if(e===void 0)throw new Error(`Unknown GGUF type ${n}`);return e}},Wn=n=>{const e=new Dn(n);if(e.u32()!==on)throw new Error("Not a GGUF file");const r=e.u32();if(r<2)throw new Error(`Unsupported GGUF version ${r}`);const t=e.u64(),a=e.u64(),s=[];let o=32,i=0,l="",c="";for(let v=0;v<a;v++){const u=e.pos,m=e.str(),R=e.u32();m===ln&&R===4?o=e.u32():m===cn&&R===2?i=e.u16():m==="general.architecture"&&R===8?l=e.str():m==="general.type"&&R===8?c=e.str():e.skipValue(R),s.push({key:m,raw:e.slice(u)})}const f=[];for(let v=0;v<t;v++){const u=e.pos,m=e.str(),R=e.u32();e.skip(R*8+4);const S=e.slice(u);f.push({name:m,raw:S,offset:e.u64()})}const _=Math.ceil(e.pos/o)*o;return{version:r,splitCount:i,arch:l,type:c,kvs:s,tensors:f,alignment:o,dataStart:_}},un=n=>d(void 0,null,function*(){let e=8388608;for(;;){e=Math.min(e,n.size);const r=new Uint8Array(yield n.slice(0,e).arrayBuffer());try{return Wn(r)}catch(t){if(!(t instanceof dn)||e===n.size)throw t;e*=4}}}),zn=n=>d(void 0,null,function*(){const e=yield un(n);return{arch:e.arch,type:e.type,splitCount:e.splitCount,tensorNames:e.tensors.map(r=>r.name)}}),Bn=class{constructor(){p(this,"parts",[]),p(this,"length",0)}bytes(n){this.parts.push(n),this.length+=n.byteLength}num(n,e,r){const t=new Uint8Array(e);r(new DataView(t.buffer)),this.bytes(t)}u16(n){this.num(n,2,e=>e.setUint16(0,n,!0))}u32(n){this.num(n,4,e=>e.setUint32(0,n,!0))}i32(n){this.num(n,4,e=>e.setInt32(0,n,!0))}u64(n){this.num(n,8,e=>e.setBigUint64(0,BigInt(n),!0))}str(n){const e=new TextEncoder().encode(n);this.u64(e.byteLength),this.bytes(e)}finish(n){const e=Math.ceil(this.length/n)*n,r=new Uint8Array(e);let t=0;for(const a of this.parts)r.set(a,t),t+=a.byteLength;return r}},Gn=n=>d(void 0,null,function*(){const{maxFileSize:e,shardSize:r}=an;if(n.size<e)return[n];const t=yield un(n);if(t.splitCount>1)throw new Error("A shard of a split GGUF is bigger than 4GB, please split the model into smaller shards");const{tensors:a,alignment:s,dataStart:o}=t,i=n.size-o,l=[];let c=0;a.forEach((u,m)=>{const R=m+1<a.length?a[m+1].offset:i;if(R<u.offset||m===0&&u.offset!==0)throw new Error("GGUF tensors are not stored in order");(l.length===0||R-c>r)&&(l.push([]),c=u.offset),l[l.length-1].push(u)});const f=t.kvs.find(u=>u.key===ln),_=(n.name||"model").replace(/\.gguf$/i,""),v=u=>String(u).padStart(5,"0");return l.map((u,m)=>{const R=u[0].offset,S=m+1<l.length?l[m+1][0].offset:i,h=m===0?t.kvs.filter(x=>!x.key.startsWith("split.")):f?[f]:[],y=new Bn;y.u32(on),y.u32(t.version),y.u64(u.length),y.u64(h.length+3);for(const x of h)y.bytes(x.raw);y.str(jn),y.u32(2),y.u16(m),y.str(cn),y.u32(2),y.u16(l.length),y.str(Ln),y.u32(5),y.i32(a.length);for(const x of u)y.bytes(x.raw),y.u64(x.offset-R);const w=y.finish(s),P=n.slice(o+R,o+S);return new File([w,P],`${_}-${v(m+1)}-of-${v(l.length)}.gguf`)})}),fn=1,hn={erro_evt:{name:"erro_evt",structName:"glue_msg_error",className:"GlueMsgError",fields:[{type:"str",name:"message",isNullable:!1}]},load_req:{name:"load_req",structName:"glue_msg_load_req",className:"GlueMsgLoadReq",fields:[{type:"arr_str",name:"model_paths",isNullable:!1},{type:"str",name:"mmproj_path",isNullable:!0},{type:"bool",name:"n_ctx_auto",isNullable:!1},{type:"bool",name:"use_mmap",isNullable:!1},{type:"bool",name:"use_mlock",isNullable:!1},{type:"int",name:"n_gpu_layers",isNullable:!1},{type:"bool",name:"token_embd_on_gpu",isNullable:!0},{type:"int",name:"rpc_mem_max",isNullable:!0},{type:"int",name:"n_ctx",isNullable:!1},{type:"int",name:"n_threads",isNullable:!1},{type:"str",name:"model_alias",isNullable:!0},{type:"int",name:"log_level",isNullable:!0},{type:"bool",name:"embeddings",isNullable:!0},{type:"bool",name:"offload_kqv",isNullable:!0},{type:"int",name:"n_batch",isNullable:!0},{type:"int",name:"n_ubatch",isNullable:!0},{type:"int",name:"n_parallel",isNullable:!0},{type:"str",name:"pooling_type",isNullable:!0},{type:"str",name:"rope_scaling_type",isNullable:!0},{type:"float",name:"rope_freq_base",isNullable:!0},{type:"float",name:"rope_freq_scale",isNullable:!0},{type:"float",name:"yarn_ext_factor",isNullable:!0},{type:"float",name:"yarn_attn_factor",isNullable:!0},{type:"float",name:"yarn_beta_fast",isNullable:!0},{type:"float",name:"yarn_beta_slow",isNullable:!0},{type:"int",name:"yarn_orig_ctx",isNullable:!0},{type:"str",name:"cache_type_k",isNullable:!0},{type:"str",name:"cache_type_v",isNullable:!0},{type:"bool",name:"kv_unified",isNullable:!0},{type:"bool",name:"flash_attn",isNullable:!0},{type:"bool",name:"swa_full",isNullable:!0},{type:"int",name:"n_ctx_checkpoints",isNullable:!0},{type:"int",name:"checkpoint_min_step",isNullable:!0},{type:"str",name:"chat_template",isNullable:!0},{type:"bool",name:"jinja",isNullable:!0},{type:"arr_str",name:"default_template_kwargs_keys",isNullable:!0},{type:"arr_str",name:"default_template_kwargs_vals",isNullable:!0},{type:"bool",name:"reasoning",isNullable:!0},{type:"int",name:"image_min_tokens",isNullable:!0},{type:"int",name:"image_max_tokens",isNullable:!0},{type:"bool",name:"warmup",isNullable:!0},{type:"bool",name:"no_kv_offload",isNullable:!0},{type:"bool",name:"mmproj_offload",isNullable:!0},{type:"bool",name:"cont_batching",isNullable:!0},{type:"int",name:"n_keep",isNullable:!0},{type:"bool",name:"ctx_shift",isNullable:!0},{type:"bool",name:"cache_idle_slots",isNullable:!0},{type:"int",name:"n_cache_reuse",isNullable:!0},{type:"arr_str",name:"lora_paths",isNullable:!0},{type:"arr_float",name:"lora_scales",isNullable:!0},{type:"bool",name:"lora_init_without_apply",isNullable:!0},{type:"str",name:"spec_draft_model",isNullable:!0},{type:"int",name:"spec_draft_ngl",isNullable:!0},{type:"int",name:"spec_draft_n_max",isNullable:!0},{type:"int",name:"spec_draft_n_min",isNullable:!0},{type:"float",name:"spec_draft_p_min",isNullable:!0},{type:"int",name:"spec_draft_threads",isNullable:!0},{type:"int",name:"spec_draft_threads_batch",isNullable:!0},{type:"str",name:"spec_type",isNullable:!0},{type:"int",name:"spec_ngram_simple_size_n",isNullable:!0},{type:"int",name:"spec_ngram_simple_size_m",isNullable:!0},{type:"int",name:"spec_ngram_simple_min_hits",isNullable:!0},{type:"int",name:"spec_ngram_mod_n_min",isNullable:!0},{type:"int",name:"spec_ngram_mod_n_max",isNullable:!0},{type:"int",name:"spec_ngram_mod_n_match",isNullable:!0},{type:"arr_str",name:"kv_overrides_keys",isNullable:!0},{type:"arr_str",name:"kv_overrides_vals",isNullable:!0},{type:"int",name:"reasoning_budget_tokens",isNullable:!0},{type:"str",name:"reasoning_budget_message",isNullable:!0},{type:"str",name:"reasoning_format",isNullable:!0},{type:"bool",name:"skip_chat_parsing",isNullable:!0},{type:"bool",name:"prefill_assistant",isNullable:!0}]},load_res:{name:"load_res",structName:"glue_msg_load_res",className:"GlueMsgLoadRes",fields:[{type:"bool",name:"success",isNullable:!1},{type:"int",name:"n_rpc_workers",isNullable:!1},{type:"int",name:"n_ctx",isNullable:!1},{type:"int",name:"n_batch",isNullable:!1},{type:"int",name:"n_ubatch",isNullable:!1},{type:"int",name:"n_vocab",isNullable:!1},{type:"int",name:"n_ctx_train",isNullable:!1},{type:"int",name:"n_embd",isNullable:!1},{type:"int",name:"n_layer",isNullable:!1},{type:"arr_str",name:"metadata_key",isNullable:!1},{type:"arr_str",name:"metadata_val",isNullable:!1},{type:"int",name:"token_bos",isNullable:!1},{type:"int",name:"token_eos",isNullable:!1},{type:"int",name:"token_eot",isNullable:!1},{type:"arr_int",name:"list_tokens_eog",isNullable:!1},{type:"bool",name:"add_bos_token",isNullable:!1},{type:"bool",name:"add_eos_token",isNullable:!1},{type:"bool",name:"has_encoder",isNullable:!1},{type:"int",name:"token_decoder_start",isNullable:!1},{type:"str",name:"media_marker",isNullable:!1},{type:"bool",name:"has_image_input",isNullable:!1},{type:"bool",name:"has_audio_input",isNullable:!1},{type:"bool",name:"has_video_input",isNullable:!1},{type:"bool",name:"has_audio_output",isNullable:!1},{type:"bool",name:"has_chat",isNullable:!1},{type:"bool",name:"has_audio_stream",isNullable:!1},{type:"bool",name:"has_live_asr",isNullable:!1},{type:"bool",name:"has_audio_duplex",isNullable:!1},{type:"int",name:"audio_input_rate",isNullable:!1},{type:"int",name:"audio_output_rate",isNullable:!1},{type:"int",name:"audio_output_channels",isNullable:!1},{type:"arr_str",name:"audio_voices",isNullable:!1}]},cmpl_req:{name:"cmpl_req",structName:"glue_msg_completion_req",className:"GlueMsgCompletionReq",fields:[{type:"bool",name:"is_chat",isNullable:!1},{type:"bool",name:"is_asr",isNullable:!1},{type:"str",name:"data_json",isNullable:!1},{type:"arr_raw",name:"files",isNullable:!1}]},cmpl_res:{name:"cmpl_res",structName:"glue_msg_completion_res",className:"GlueMsgCompletionRes",fields:[{type:"bool",name:"success",isNullable:!1},{type:"int",name:"req_id",isNullable:!1}]},embd_req:{name:"embd_req",structName:"glue_msg_embedding_req",className:"GlueMsgEmbeddingReq",fields:[{type:"str",name:"data_json",isNullable:!1},{type:"arr_raw",name:"files",isNullable:!1}]},embd_res:{name:"embd_res",structName:"glue_msg_embedding_res",className:"GlueMsgEmbeddingRes",fields:[{type:"bool",name:"success",isNullable:!1},{type:"str",name:"message",isNullable:!1},{type:"int",name:"req_id",isNullable:!1}]},rrnk_req:{name:"rrnk_req",structName:"glue_msg_rerank_req",className:"GlueMsgRerankReq",fields:[{type:"str",name:"data_json",isNullable:!1}]},rrnk_res:{name:"rrnk_res",structName:"glue_msg_rerank_res",className:"GlueMsgRerankRes",fields:[{type:"bool",name:"success",isNullable:!1},{type:"int",name:"req_id",isNullable:!1}]},sys1_req:{name:"sys1_req",structName:"glue_msg_systemone_req",className:"GlueMsgSystemoneReq",fields:[{type:"str",name:"data_json",isNullable:!1}]},sys1_res:{name:"sys1_res",structName:"glue_msg_systemone_res",className:"GlueMsgSystemoneRes",fields:[{type:"bool",name:"success",isNullable:!1},{type:"int",name:"req_id",isNullable:!1}]},tts__req:{name:"tts__req",structName:"glue_msg_tts_req",className:"GlueMsgTtsReq",fields:[{type:"str",name:"data_json",isNullable:!1},{type:"arr_raw",name:"files",isNullable:!1}]},tts__res:{name:"tts__res",structName:"glue_msg_tts_res",className:"GlueMsgTtsRes",fields:[{type:"bool",name:"success",isNullable:!1},{type:"str",name:"message",isNullable:!1},{type:"int",name:"req_id",isNullable:!1}]},rtst_req:{name:"rtst_req",structName:"glue_msg_realtime_start_req",className:"GlueMsgRealtimeStartReq",fields:[{type:"str",name:"data_json",isNullable:!1}]},rtst_res:{name:"rtst_res",structName:"glue_msg_realtime_start_res",className:"GlueMsgRealtimeStartRes",fields:[{type:"bool",name:"success",isNullable:!1},{type:"str",name:"message",isNullable:!1},{type:"int",name:"req_id",isNullable:!1}]},rtsd_req:{name:"rtsd_req",structName:"glue_msg_realtime_send_req",className:"GlueMsgRealtimeSendReq",fields:[{type:"int",name:"req_id",isNullable:!1},{type:"str",name:"data_json",isNullable:!1}]},rtsd_res:{name:"rtsd_res",structName:"glue_msg_realtime_send_res",className:"GlueMsgRealtimeSendRes",fields:[{type:"bool",name:"success",isNullable:!1}]},gres_req:{name:"gres_req",structName:"glue_msg_get_result_req",className:"GlueMsgGetResultReq",fields:[{type:"int",name:"req_id",isNullable:!1}]},gres_res:{name:"gres_res",structName:"glue_msg_get_result_res",className:"GlueMsgGetResultRes",fields:[{type:"bool",name:"success",isNullable:!1},{type:"bool",name:"has_more",isNullable:!1},{type:"bool",name:"is_error",isNullable:!1},{type:"str",name:"data_json",isNullable:!1},{type:"raw",name:"data_raw",isNullable:!1}]},cncl_req:{name:"cncl_req",structName:"glue_msg_cancel_req",className:"GlueMsgCancelReq",fields:[{type:"int",name:"req_id",isNullable:!1}]},cncl_res:{name:"cncl_res",structName:"glue_msg_cancel_res",className:"GlueMsgCancelRes",fields:[{type:"bool",name:"success",isNullable:!1}]},slsv_req:{name:"slsv_req",structName:"glue_msg_slot_save_req",className:"GlueMsgSlotSaveReq",fields:[{type:"int",name:"id_slot",isNullable:!1}]},slsv_res:{name:"slsv_res",structName:"glue_msg_slot_save_res",className:"GlueMsgSlotSaveRes",fields:[{type:"bool",name:"success",isNullable:!1},{type:"str",name:"message",isNullable:!1},{type:"int",name:"n_tokens",isNullable:!1},{type:"raw",name:"data",isNullable:!1}]},slrs_req:{name:"slrs_req",structName:"glue_msg_slot_restore_req",className:"GlueMsgSlotRestoreReq",fields:[{type:"int",name:"id_slot",isNullable:!1},{type:"raw",name:"data",isNullable:!1}]},slrs_res:{name:"slrs_res",structName:"glue_msg_slot_restore_res",className:"GlueMsgSlotRestoreRes",fields:[{type:"bool",name:"success",isNullable:!1},{type:"str",name:"message",isNullable:!1},{type:"int",name:"n_tokens",isNullable:!1}]},tokn_req:{name:"tokn_req",structName:"glue_msg_tokenize_req",className:"GlueMsgTokenizeReq",fields:[{type:"str",name:"data_json",isNullable:!1}]},tokn_res:{name:"tokn_res",structName:"glue_msg_tokenize_res",className:"GlueMsgTokenizeRes",fields:[{type:"str",name:"data_json",isNullable:!1}]},dtkn_req:{name:"dtkn_req",structName:"glue_msg_detokenize_req",className:"GlueMsgDetokenizeReq",fields:[{type:"str",name:"data_json",isNullable:!1}]},dtkn_res:{name:"dtkn_res",structName:"glue_msg_detokenize_res",className:"GlueMsgDetokenizeRes",fields:[{type:"str",name:"data_json",isNullable:!1}]},tbop_req:{name:"tbop_req",structName:"glue_msg_test_backend_ops_req",className:"GlueMsgTestBackendOpsReq",fields:[{type:"arr_str",name:"args",isNullable:!1}]},tbop_res:{name:"tbop_res",structName:"glue_msg_test_backend_ops_res",className:"GlueMsgTestBackendOpsRes",fields:[{type:"int",name:"retcode",isNullable:!1},{type:"bool",name:"success",isNullable:!1}]}},te=new Uint8Array([71,76,85,69]),xe=0,Hn=1,Jn=2,Yn=3,Kn=4,Vn=5,Qn=6,Xn=7,Zn=8,et=9,nt=10,mn={str:Kn,int:Jn,float:Yn,bool:Hn,raw:Vn,arr_str:et,arr_int:Xn,arr_float:Zn,arr_bool:Qn,arr_raw:nt,null:xe};function tt(n){let e=0;const r=new DataView(n.buffer),t=()=>{const h=r.getUint32(e,!0);return e+=4,h},a=()=>{const h=r.getInt32(e,!0);return e+=4,h},s=()=>{const h=r.getFloat32(e,!0);return e+=4,h},o=()=>t()!==0,i=h=>{const y=h??t(),w=new TextDecoder().decode(n.slice(e,e+y));return e+=y,w},l=()=>{const h=t(),y=n.slice(e,e+h);return e+=h,y},c=h=>{const y=t(),w=new Array(y);for(let P=0;P<y;P++)w[P]=h();return w},f=()=>null,_=h=>{switch(h.type){case"str":return i();case"int":return a();case"float":return s();case"bool":return o();case"raw":return l();case"arr_str":return c(i);case"arr_int":return c(a);case"arr_float":return c(s);case"arr_bool":return c(o);case"arr_raw":return c(l);case"null":return f()}},v=n[0]===te[0]&&n[1]===te[1]&&n[2]===te[2]&&n[3]===te[3];if(e+=4,!v)throw new Error("Invalid magic number");if(t()!==fn)throw new Error("Invalid version number");const m=i(8),R=hn[m];if(!R)throw new Error(`Unknown message name: ${m}`);const S={_name:m};for(const h of R.fields){const y=t();if(y===xe){if(!h.isNullable)throw new Error(`${m}: Expect field ${h.name} to be non-nullable`);S[h.name]=null;continue}if(y!==mn[h.type])throw new Error(`${m}: Expect field ${h.name} to have type ${h.type}`);S[h.name]=_(h)}return S}function rt(n){const e=hn[n._name];if(!e)throw new Error(`Unknown message name: ${n._name}`);const r=[],t=u=>{const m=new ArrayBuffer(4);new DataView(m).setUint32(0,u,!0),r.push(new Uint8Array(m))},a=u=>{const m=new ArrayBuffer(4);new DataView(m).setInt32(0,u,!0),r.push(new Uint8Array(m))},s=u=>{const m=new ArrayBuffer(4);new DataView(m).setFloat32(0,u,!0),r.push(new Uint8Array(m))},o=u=>{t(u?1:0)},i=u=>{const m=new TextEncoder().encode(u);t(m.byteLength),r.push(m)},l=u=>{t(u.byteLength),r.push(u)},c=(u,m)=>{t(u.length);for(const R of u)m(R)};r.push(te),t(fn);{const u=new TextEncoder().encode(n._name);r.push(u)}for(const u of e.fields){const m=n[u.name];if(!u.isNullable&&m==null)throw new Error(`${n._name}: Expect field ${u.name} to be non-nullable`);if(m==null){t(xe);continue}switch(t(mn[u.type]),u.type){case"str":i(m);break;case"int":a(m);break;case"float":s(m);break;case"bool":o(m);break;case"raw":l(m);break;case"arr_str":c(m,i);break;case"arr_int":c(m,a);break;case"arr_float":c(m,s);break;case"arr_bool":c(m,o);break;case"arr_raw":c(m,l);break}}const f=r.reduce((u,m)=>u+m.byteLength,0),_=new Uint8Array(f);let v=0;for(const u of r)_.set(u,v),v+=u.byteLength;return _}new TextDecoder;var $e=/-(\d{5})-of-(\d{5})\.gguf(?:\?.*)?$/,Pe=n=>{const e=n.match($e);return e?{baseURL:n.replace($e,""),current:parseInt(e[1]),total:parseInt(e[2])}:{baseURL:n,current:1,total:1}},st=n=>{n.every(r=>!!r.name)&&n.length>1&&n.sort((t,a)=>{const s=Pe(t.name),o=Pe(a.name);return s.current-o.current})},at=n=>new Promise(e=>setTimeout(e,n)),Ce=n=>typeof document>"u"?new URL(n,self.location.href).href:new URL(n,document.baseURI).href,Te=(n,e)=>Array(Math.max(e-String(n).length+1,0)).join("0")+n,fe=n=>n.reduce((e,r)=>e+r,0),de=n=>!!(n!=null&&n.startsWith),pn="mmproj.gguf",_n="draft.gguf",Ie=n=>d(void 0,null,function*(){let e;try{e=yield zn(n)}catch{return{role:"model"}}if(e.arch==="clip")return{role:"mmproj"};if(e.type==="adapter")return{role:"lora"};if(e.arch==="dflash")return{role:"draft",spec_type:"draft-dflash"};if(e.arch==="eagle3")return{role:"draft",spec_type:"draft-eagle3"};if(e.splitCount<=1){const r=new Set,t=new Set;for(const a of e.tensorNames){const s=a.match(/^blk\.(\d+)\.(nextn\.)?/);s&&(r.add(s[1]),s[2]&&t.add(s[1]))}if(t.size>0&&[...r].every(a=>t.has(a)))return{role:"draft",spec_type:"draft-mtp"}}return{role:"model"}}),ot=(n,e,...r)=>d(void 0,[n,e,...r],function*(t,a,s=[]){const o=[];let i=null,l=null;const c=[...s],f=(S,h)=>{if(l)throw new Error("More than one speculative draft model is given");l={blob:S,spec_type:h}};if(a){const S=yield Ie(a);f(a,S.role==="draft"?S.spec_type:"draft-simple")}for(const S of t){const h=yield Ie(S);if(h.role==="mmproj"){if(i)throw new Error("More than one mmproj file is given");i=S}else h.role==="lora"?c.push(S):h.role==="draft"?f(S,h.spec_type):o.push(S)}if(o.length===0)throw new Error("No model file is given");o.length===1&&o.splice(0,1,...yield Gn(o[0])),st(o);const _=o.map((S,h)=>({blob:S,name:`model-${Te(h+1,5)}-of-${Te(o.length,5)}.gguf`})),v=i?{blob:i,name:pn}:null,u=l,m=u?{blob:u.blob,name:_n,spec_type:u.spec_type}:null,R=c.map((S,h)=>({blob:S,name:`lora-${h+1}.gguf`}));return{llm:_,mmproj:v,draft:m,loras:R,all:[..._,...v?[v]:[],...m?[{blob:m.blob,name:m.name}]:[],...R]}}),Fe=()=>(n=>d(void 0,null,function*(){try{return typeof MessageChannel<"u"&&new MessageChannel().port1.postMessage(new SharedArrayBuffer(1)),WebAssembly.validate(n)}catch{return!1}}))(new Uint8Array([0,97,115,109,1,0,0,0,1,4,1,96,0,0,3,2,1,0,5,4,1,3,1,1,10,11,1,9,0,65,0,254,16,2,0,26,11])),it=()=>d(void 0,null,function*(){return WebAssembly.validate(new Uint8Array([0,97,115,109,1,0,0,0,1,4,1,96,0,0,3,2,1,0,10,8,1,6,0,6,64,25,11,11]))}),lt=()=>d(void 0,null,function*(){return WebAssembly.validate(new Uint8Array([0,97,115,109,1,0,0,0,1,5,1,96,0,1,123,3,2,1,0,10,10,1,8,0,65,0,253,15,253,98,11]))}),ce=()=>!!WebAssembly.Suspending,Ue=()=>!!navigator.gpu,gn=()=>WebAssembly.validate(new Uint8Array([0,97,115,109,1,0,0,0,1,5,1,96,0,1,123,3,2,1,0,10,15,1,13,0,65,0,253,15,65,0,253,15,253,128,2,11])),ct=()=>d(void 0,null,function*(){if(!(yield it()))throw new Error("WebAssembly runtime does not support exception handling");if(!(yield lt()))throw new Error("WebAssembly runtime does not support SIMD")}),he=()=>!!navigator.userAgent.match(/Firefox\/([0-9\.]+)(?:\s|$)/),dt=/^.*\.gguf(?:\?.*)?$/,ut=n=>dt.test(n),yn=()=>!!navigator.userAgent.match(/Version\/([0-9\._]+).*Mobile.*Safari.*/),wn=n=>{const e=URL.createObjectURL(de(n)?new Blob([n],{type:"text/javascript"}):n);return new Worker(e,{type:"module"})},ft=n=>(...e)=>{let r=[],t,a;return r.push(new Promise((s,o)=>{t=s,a=o})),n(...e,(s,o,i)=>{if(i){a(i);return}t([s,o]),r.push(new Promise((l,c)=>{t=l,a=c}))}),function(){return Ee(this,null,function*(){let s;for(let o=0,i=!1;!i;o++)[s,i]=yield new K(r[o]),delete r[o],s!==void 0&&(yield s)})}()},ie=n=>ce()||n,ht=()=>!ce()||!gn(),qe=16,je={autoMinSize:2.5*1024*1024*1024,mainMemMax:3584},me="b12637-0b51bb2",mt=`// Start the main llama.cpp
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
`,pt=`let accessHandle;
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
`,_t=`// Firefox resolves WebGPU promises (onSubmittedWorkDone, mapAsync) only on a 100 ms timer: https://bugzilla.mozilla.org/show_bug.cgi?id=1870699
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
`,Le=`// transport for ggml-rpc between wasm instances, see cpp/wllama-rpc-transport.cpp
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
`,bn=new WeakMap,gt=n=>bn.get(n),yt=class{isSupported(){var n;return typeof navigator<"u"&&"storage"in navigator&&!!((n=navigator.storage)!=null&&n.getDirectory)}read(n){return d(this,null,function*(){try{const t=yield(yield(yield ae()).getFileHandle(n)).getFile();return bn.set(t,[vn,n]),t}catch{return null}})}write(n,e,r,t=0){return d(this,null,function*(){const a=yield Oe(n,t),s=e.getReader();try{for(;;){const{done:o,value:i}=yield s.read();if(o)break;yield a.write(i)}}finally{yield a.close()}})}canWriteAt(){return!0}openWriter(n,e){return d(this,null,function*(){const r=yield Oe(n,e);let t=Promise.resolve();const a=s=>t=t.then(s,s);return{write:(s,o)=>a(()=>r.writeAt(s,o)),close:()=>a(()=>r.close())}})}getSize(n){return d(this,null,function*(){try{return(yield(yield(yield ae()).getFileHandle(n)).getFile()).size}catch{return-1}})}list(){return d(this,null,function*(){const n=yield ae(),e=[];try{for(var r=sn(n.entries()),t,a,s;t=!(a=yield r.next()).done;t=!1){const[o,i]=a.value;if(i.kind==="file"){const l=yield i.getFile();e.push({key:o,size:l.size})}}}catch(o){s=[o]}finally{try{t&&(a=r.return)&&(yield a.call(r))}finally{if(s)throw s[0]}}return e})}delete(n){return d(this,null,function*(){try{yield(yield ae()).removeEntry(n)}catch(e){if((e==null?void 0:e.name)!=="NotFoundError")throw e}})}},vn="cache";function ae(){return d(this,null,function*(){return(yield navigator.storage.getDirectory()).getDirectoryHandle(vn,{create:!0})})}function Oe(n,e){return d(this,null,function*(){const r=wn(pt);let t,a;r.onmessage=o=>{o.data.ok?t(null):o.data.err&&a(o.data.err)},r.onerror=o=>{var i;return a==null?void 0:a((i=o.message)!=null?i:o)};const s=o=>new Promise((i,l)=>{t=i,a=l,r.postMessage(o,yn()?void 0:{transfer:"buf"in o&&o.buf?[o.buf.buffer]:[]})});return yield s({action:"open",filename:n,offset:e}),{write:o=>s({action:"write",buf:o}),writeAt:(o,i)=>s({action:"write-at",buf:i,pos:o}),close:()=>d(this,null,function*(){yield s({action:"close"}),r.terminate()})}})}var wt="fs.read_req",De="wllama_js",bt=`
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
`,pe=class{constructor(n,e,r,t){p(this,"resources"),p(this,"logger"),p(this,"suppressNativeLog"),p(this,"taskQueue",[]),p(this,"taskId",1),p(this,"resultQueue",[]),p(this,"busy",!1),p(this,"exited",!1),p(this,"exitCtrl",new AbortController),p(this,"worker"),p(this,"multiThread"),p(this,"nbThread"),p(this,"useAsyncFile"),p(this,"fileBlobs",new Map),this.resources=n,this.nbThread=e,this.multiThread=e>0,this.logger=t,this.suppressNativeLog=r,this.useAsyncFile=ie(n.compat)}compileWasm(){return d(this,null,function*(){const n=this.resources.wasmPath,e=()=>fetch(n,{credentials:"same-origin",signal:this.exitCtrl.signal});if(typeof WebAssembly.compileStreaming=="function")try{return yield WebAssembly.compileStreaming(e())}catch(t){this.throwIfExited(),this.logger.warn(`wasm streaming compile failed: ${t}; falling back to ArrayBuffer instantiation`)}const r=yield e();if(!r.ok)throw new Error(`Failed to fetch wasm from ${n}`);return yield WebAssembly.compile(yield r.arrayBuffer())})}getModuleCode(n){return d(this,null,function*(){let e;if(this.resources.jsPath)if(this.resources.jsPath.code)e=this.resources.jsPath.code;else if(de(this.resources.jsPath)){const r=yield fetch(this.resources.jsPath,{signal:this.exitCtrl.signal});if(!r.ok)throw new Error(`Failed to fetch worker code from ${this.resources.jsPath}`);e=yield r.text()}else throw new Error("No JS code provided for worker");else return this.getEmbeddedModuleCode(n);return e.includes("var Module")?e:(this.logger.warn('The worker JS has no emscripten code, using the JS embedded in the wasm file. The "worker" option of setCompat() is no longer needed.'),this.getEmbeddedModuleCode(n))})}getEmbeddedModuleCode(n){const e=WebAssembly.Module.customSections(n,De);if(e.length===0)throw new Error(`The wasm file "${this.resources.wasmPath}" does not contain the JS code ("${De}" section). Make sure the wasm file comes from the same version of wllama.`);return new TextDecoder().decode(e[0])}throwIfExited(){if(this.exited)throw new g("The model was unloaded","model_not_loaded")}moduleInit(n,e){return d(this,null,function*(){let r,t;try{r=yield this.compileWasm(),t=bt+(yield this.getModuleCode(r))}catch(c){throw this.throwIfExited(),c}this.throwIfExited(),this.resources.noWebGPU&&(t='try{Object.defineProperty(WorkerNavigator.prototype,"gpu",{get:()=>({requestAdapter:async()=>null})});}catch(e){}'+t);let a=t.replace("var Module","var ___Module");const s={pathConfig:{"wllama.wasm":this.resources.wasmPath},nbThread:this.nbThread,compat:this.resources.compat},o=[`const RUN_OPTIONS = ${JSON.stringify(s)};`,_t,`function wModuleInit() { ${a}; return Module; }`,Le,mt].join(`;

`);this.worker=wn(o),this.worker.onmessage=this.onRecvMsg.bind(this),this.worker.onerror=this.logger.error;const i=yield this.pushTask({verb:"module.init",args:[new Blob([Le,`;
`,t],{type:"text/javascript"}),this.useAsyncFile,r,e],callbackId:this.taskId++}),l=[];for(const c of n){const f=!this.useAsyncFile,_=yield this.fileAlloc(c.name,c.blob.size,f,this.useAsyncFile?gt(c.blob):void 0);l.push(A({id:_},c)),this.useAsyncFile&&this.fileBlobs.set(c.name,c.blob)}return this.useAsyncFile||(yield Promise.all(l.map(c=>this.fileWrite(c.id,c.blob)))),i})}wllamaStart(){return d(this,null,function*(){const n=yield this.pushTask({verb:"wllama.start",args:[],callbackId:this.taskId++});return this.parseResult(n)})}wllamaAction(n,e){return d(this,null,function*(){const r=rt(e),t=yield this.pushTask({verb:"wllama.action",args:[n,r],callbackId:this.taskId++}),a=tt(t);if(a._name==="erro_evt")throw new g(a.message,"inference_error");return a})}wllamaExit(){return d(this,null,function*(){this.worker&&this.worker.terminate(),this.exited=!0,this.exitCtrl.abort(),this.rejectAll(new g("The model was unloaded","model_not_loaded"))})}rpcServe(n,e){return d(this,null,function*(){yield this.pushTask({verb:"rpc.serve",args:[n,e],callbackId:this.taskId++})})}wllamaDebug(){return d(this,null,function*(){const n=yield this.pushTask({verb:"wllama.debug",args:[],callbackId:this.taskId++});return JSON.parse(n)})}fileAlloc(n,e,r,t){return d(this,null,function*(){return(yield this.pushTask({verb:"fs.alloc",args:[n,e,r,t],callbackId:this.taskId++})).fileId})}fileWrite(n,e){return d(this,null,function*(){const r=e.stream().getReader();let t=0;for(;;){const{done:a,value:s}=yield r.read();if(a)break;const o=s.byteLength;yield this.pushTask({verb:"fs.write",args:[n,s,t],callbackId:this.taskId++},[s.buffer]),t+=o}})}fileReadResponse(n,e,r){return d(this,null,function*(){var t;try{const a=this.fileBlobs.get(n);if(!a)throw new Error(`blob not found for name="${n}"`);const o=yield a.slice(e,e+r).arrayBuffer();this.worker.postMessage({verb:"fs.read_res",args:[o]},{transfer:[o]})}catch(a){this.logger.error("fileReadResponse failed, terminating worker:",a),(t=this.worker)==null||t.terminate(),this.worker=void 0,this.abort(`File read failed: ${a}`,a.stack||"")}})}parseResult(n){const e=JSON.parse(n);if(e&&e.error)throw new Ye("Unknown error, please see console.log","");return e}pushTask(n,e){return new Promise((r,t)=>{if(this.exited){t(new g("The model was unloaded","model_not_loaded"));return}this.taskQueue.push({resolve:r,reject:t,param:n,buffers:e}),this.runTaskLoop()})}runTaskLoop(){return d(this,null,function*(){var n;if(!this.busy){for(this.busy=!0;;){const e=this.taskQueue.shift();if(!e)break;this.resultQueue.push(e),this.worker.postMessage(e.param,yn()?void 0:{transfer:(n=e.buffers)!=null?n:[]})}this.busy=!1}})}onRecvMsg(n){if(!n.data)return;const{verb:e,args:r}=n.data;if(e&&e.startsWith("console.")){if(this.suppressNativeLog)return;e.endsWith("debug")&&this.logger.debug(...r),e.endsWith("log")&&this.logger.log(...r),e.endsWith("warn")&&this.logger.warn(...r),e.endsWith("error")&&this.logger.error(...r);return}else if(e==="signal.abort"){const[o,i,l,c]=r;c&&this.logger.error(c);let f="",_=String(i).replace("Build with -sASSERTIONS for more info.","");o==="abort"?(_=`(ABORT) ${_}`,f=l.replace(/\|/g,`
`)):o==="exception"&&(f=l),this.logger.error(`Stack trace (${o}):
`+f),this.abort(_,f);return}if(e===wt){const[o,i,l]=r;this.fileReadResponse(o,i,l).catch(()=>{});return}const{callbackId:t,result:a,err:s}=n.data;if(t){const o=this.resultQueue.findIndex(i=>i.param.callbackId===t);if(o!==-1){const i=this.resultQueue.splice(o,1)[0];s?i.reject(s):i.resolve(a)}else this.logger.error(`Cannot find waiting task with callbackId = ${t}`)}}abort(n,e){this.rejectAll(new Ye(n.length==0?"(unknown error)":n,e))}rejectAll(n){for(;this.resultQueue.length>0;){const e=this.resultQueue.pop();if(!e)break;e.reject(n)}for(;this.taskQueue.length>0;){const e=this.taskQueue.pop();if(!e)break;e.reject(n)}}},Ne="https://huggingface.co",vt=["Q4_K_M","Q8_0"];function kt(n,e){return d(this,null,function*(){var r;const t=`${Ne}/api/models/${n}/tree/main?recursive=true`,a={Accept:"application/json"};e&&(a.Authorization=`Bearer ${e}`);const s=yield fetch(t,{headers:a});if(!s.ok){let o=s.statusText;try{o=(r=(yield s.json()).error)!=null?r:o}catch{}throw new Error(`HF API error (${s.status}): ${o}`)}return s.json()})}function _e(n,e){const r=e.match(/^(.+)-(\d{5})-of-(\d{5})\.gguf$/i);if(!r)return e;const t=`${r[1]}-00001-of-${r[3]}.gguf`;return n.some(a=>a.path===t)?t:e}function We(n,e,r){const t=n.filter(a=>{if(a.type!=="file"||!a.path.toLowerCase().endsWith(".gguf"))return!1;const s=a.path.toLowerCase().includes("mmproj");return r?s:!s});if(t.length===0)return null;if(e){const a=e.toUpperCase(),s=t.find(o=>o.path.toUpperCase().includes(a));return s?_e(t,s.path):null}for(const a of vt){const s=t.find(o=>o.path.toUpperCase().includes(a));if(s)return _e(t,s.path)}return _e(t,t[0].path)}function Mt(n){return d(this,null,function*(){const{repo:e,file:r,quant:t,mmprojFile:a,mmprojQuant:s,hfToken:o}=n,i=yield kt(e,o),l=r??We(i,t,!1);if(!l)throw new Error(`No GGUF file found in repo "${e}"`);const c={url:`${Ne}/${e}/resolve/main/${l}`};if(a||s!==void 0){const f=a??We(i,s,!0);f&&(c.mmprojUrl=`${Ne}/${e}/resolve/main/${f}`)}if(o){const f=new URLSearchParams({token:o});c.url+=`?${f}`,c.mmprojUrl&&(c.mmprojUrl+=`?${f}`)}return c})}function Nt(n,e){return d(this,null,function*(){if(!n.includes("/resolve/"))return;const r=n.replace("/resolve/","/raw/");try{const a=(yield fetch(r,{headers:e}).then(s=>s.text())).match(/^oid sha256:([0-9a-f]{64})$/m);return a?a[1]:void 0}catch{return}})}function ge(n){return{algorithm:"SHA-256",value:n}}var St=class{isSupported(){var n;return typeof navigator<"u"&&typeof((n=navigator.crossOriginStorage)==null?void 0:n.getFileHandle)=="function"}read(n){return d(this,null,function*(){try{return(yield navigator.crossOriginStorage.getFileHandle(ge(n))).getFile()}catch{return null}})}write(n,e){return d(this,null,function*(){const t=yield(yield navigator.crossOriginStorage.getFileHandle(ge(n),{create:!0,origins:"*"})).createWritable(),a=e.getReader();try{for(;;){const{done:s,value:o}=yield a.read();if(s)break;yield t.write(o)}}finally{yield t.close()}})}getSize(n){return d(this,null,function*(){try{return(yield(yield navigator.crossOriginStorage.getFileHandle(ge(n))).getFile()).size}catch{return-1}})}list(){return d(this,null,function*(){throw new Error("not implemented")})}delete(n){return d(this,null,function*(){throw new Error("not implemented")})}},At=class{constructor(){p(this,"cos",new St),p(this,"priv",new yt)}isSupported(){return this.priv.isSupported()}read(n,e){return d(this,null,function*(){if(e!=null&&e.sha256&&this.cos.isSupported()){const r=yield this.cos.read(e.sha256);if(r)return r}return this.priv.read(n)})}write(n,e,r,t=0){return d(this,null,function*(){if(r!=null&&r.sha256&&this.cos.isSupported()){if(t>0)throw new Error("COS backend cannot write at an offset");yield this.cos.write(r.sha256,e)}else yield this.priv.write(n,e,void 0,t)})}canWriteAt(n){return!(n!=null&&n.sha256&&this.cos.isSupported())}openWriter(n,e,r){if(!this.canWriteAt(r))throw new Error("COS backend cannot write at an offset");return this.priv.openWriter(n,e)}getSize(n,e){return d(this,null,function*(){if(e!=null&&e.sha256&&this.cos.isSupported()){const r=yield this.cos.getSize(e.sha256);if(r!==-1)return r}return this.priv.getSize(n)})}list(){return d(this,null,function*(){return this.priv.list()})}delete(n){return d(this,null,function*(){return this.priv.delete(n)})}},H="__metadata__",ee="__partial__",Et=5,xt=4,ye={partsMinSize:64*1024*1024,partSize:32*1024*1024,savePrefixEvery:256*1024*1024},Rt="polyfill_for_older_version";function we(n){if(n&&n.sha256)return{sha256:n.sha256}}var $t=class{constructor(n=[new At]){p(this,"sb");for(const e of n)if(e.isSupported()){this.sb=e;return}throw new Error("No supported storage backend found")}getNameFromURL(n){return d(this,null,function*(){return ve(n,"")})}write(n,e,r){return d(this,null,function*(){yield this.sb.write(n,e),yield this.writeMetadata(n,r)})}download(n){return d(this,arguments,function*(e,r={}){var t,a,s,o,i,l,c,f,_,v,u,m,R,S,h,y;const w=yield ve(e,""),P=yield Nt(e,(t=r.headers)!=null?t:{}),x=P?{sha256:P}:void 0,D=(o=(s=(a=this.sb).canWriteAt)==null?void 0:s.call(a,x))!=null?o:!1;let N=0,q="";const W=yield this.sb.getSize(w,x);if(W!==-1){const I=yield this.readMetadata(w);if((I==null?void 0:I.originalURL)===e&&I.originalSize===W){const z=A(A({},I),(i=r.metadataAdditional)!=null?i:{});JSON.stringify(z)!==JSON.stringify(I)&&(yield this.writeMetadata(w,z));return}const M=I?null:yield this.readMetadata(`${ee}${w}`),V=Math.min((l=M==null?void 0:M.contiguous)!=null?l:W,W);if(D&&(M==null?void 0:M.originalURL)===e&&He(M.etag)&&V<M.originalSize)N=V,q=M.etag;else{const z=yield fetch(e,A({method:"HEAD"},r.headers?{headers:r.headers}:{})),G=parseInt((c=z.headers.get("content-length"))!=null?c:"0",10),re=Ge(z.headers.get("etag")),ue=(M==null?void 0:M.contiguous)===void 0||M.contiguous===G;if(G>0&&G===W&&ue){yield this.writeMetadata(w,A({originalURL:e,originalSize:G,etag:re,sha256:P},(f=r.metadataAdditional)!=null?f:{}));return}yield this.sb.delete(w),yield this.sb.delete(`${H}${w}`)}}const L=(_=r.retries)!=null?_:Et,O=r.progressCallback;let T=0,b=0,C=0,$=N,F=N>0,U=N,E=D;const k=Be(r.headers);for(;;){let I=!1;try{const M=yield fetch(e,A({headers:A(A({},k),N>0||E?{Range:`bytes=${N}-`}:{})},r.signal?{signal:r.signal}:{}));if(M.status===416&&N>0){N=0,F=!1;continue}if(!M.ok||!M.body)throw new ze(`Failed to fetch ${e}: HTTP ${M.status}`);const V=(v=M.headers.get("etag"))!=null?v:"",z=be(M);if(N>0){if(!(M.status===206&&V===q&&(z==null?void 0:z.start)===N)&&(N=0,F=!1,M.status===206)){yield M.body.cancel();continue}}else if(M.status===206&&!z){if(yield M.body.cancel(),!E)throw new Error(`A partial response that cannot be checked: ${e}`);E=!1;continue}else if(M.status===206&&z&&z.start!==0)throw yield M.body.cancel(),new Error(`Wrong range from the server: ${e}`);q=V,T=M.status===206?(u=z==null?void 0:z.total)!=null?u:0:parseInt((m=M.headers.get("content-length"))!=null?m:"0",10),F=D&&He(q)&&T>0,F&&N===0&&(yield this.sb.delete(w),yield this.writeMetadata(`${ee}${w}`,{originalURL:e,originalSize:T,etag:q})),b=N;const G=(R=r.connections)!=null?R:xt;if(F&&M.status===206&&G>1&&T-N>=ye.partsMinSize&&this.sb.openWriter){let Q=0;if(yield this.downloadParts({url:e,fileKey:w,hint:x,response:M,offset:N,total:T,etag:q,connections:G,options:r,onBytes:X=>{b+=X;const Z=Date.now();O&&Z-Q>100&&(Q=Z,O({loaded:b,total:T}))},onPrefix:X=>U=X}),O==null||O({loaded:b,total:T}),b<T)throw new Error(`Incomplete download: ${b} of ${T} bytes`);break}let re=0;const ue=new TransformStream({transform(Q,X){if(b+=Q.byteLength,O){const Z=Date.now();Z-re>100&&(re=Z,O({loaded:b,total:T}))}X.enqueue(Q)},flush(){O==null||O({loaded:b,total:T||b})}});if(I=!0,yield this.sb.write(w,M.body.pipeThrough(ue),x,N),T>0&&b<T)throw new Error(`Incomplete download: ${b} of ${T} bytes`);break}catch(M){if(M instanceof ze||((S=r.signal)==null?void 0:S.aborted)||(M==null?void 0:M.name)==="QuotaExceededError"||(M==null?void 0:M.name)==="NoModificationAllowedError")throw M;const z=F?yield this.sb.getSize(w,x):0,G=Math.min(z,I?b:U);if(U=G,G>$?(C=0,$=G):C++,L===0||C>L)throw M;N=Math.max(G,0),C>0&&(yield at(1e3*qn(2,C-1)),(h=r.signal)==null||h.throwIfAborted())}}const j=A({originalURL:e,originalSize:T||b,etag:Ge(q)},(y=r.metadataAdditional)!=null?y:{});P&&(j.sha256=P),yield this.writeMetadata(w,j),yield this.sb.delete(`${H}${ee}${w}`)})}downloadParts(n){return d(this,null,function*(){var e,r,t,a;const{url:s,fileKey:o,offset:i,total:l,etag:c}=n,f=ye.partSize,_=Math.ceil((l-i)/f),v=b=>[i+b*f,Math.min(l,i+(b+1)*f)];let u=Promise.resolve();const m=b=>u=u.then(()=>this.writeMetadata(`${ee}${o}`,{originalURL:s,originalSize:l,etag:c,contiguous:b}));yield m(i),n.onPrefix(i);const R=yield this.sb.openWriter(o,i,n.hint),S=new AbortController,h=()=>S.abort();(e=n.options.signal)==null||e.addEventListener("abort",h);const y=new Array(_).fill(!1);let w=0,P=i;const x=b=>d(this,null,function*(){for(y[b]=!0;w<_&&y[w];)w++;const C=Math.min(l,i+w*f);n.onPrefix(C),C-P>=ye.savePrefixEvery&&(P=C,yield m(C))}),D=(b,C,$)=>d(this,null,function*(){const F=b.getReader(),U=()=>F.cancel().catch(()=>{});S.signal.addEventListener("abort",U);let E=C;try{for(;E<$;){const{done:k,value:j}=yield F.read();if(k&&S.signal.aborted)throw new DOMException("Aborted","AbortError");if(k)throw new Error(`Incomplete part: ${E} of ${$} bytes`);const I=Math.min(j.byteLength,$-E);yield R.write(E,j.subarray(0,I)),E+=I,n.onBytes(I)}}finally{S.signal.removeEventListener("abort",U),F.cancel().catch(()=>{})}});let N=1;const q=()=>d(this,null,function*(){for(var b,C,$,F;N<_;){const U=N++,[E,k]=v(U),j=yield fetch(s,{headers:B(A({},Be(n.options.headers)),{Range:`bytes=${E}-${k-1}`}),signal:S.signal});if(j.status!==206||!j.body||((b=j.headers.get("etag"))!=null?b:"")!==c||((C=be(j))==null?void 0:C.start)!==E||(($=be(j))==null?void 0:$.total)!==l)throw(F=j.body)==null||F.cancel().catch(()=>{}),new Error(`The file changed on the server or the range is not supported: ${s}`);yield D(j.body,E,k),yield x(U)}}),L=[d(this,null,function*(){yield D(n.response.body,...v(0)),yield x(0),yield q()}),...Array.from({length:n.connections-1},q)].map(b=>b.catch(C=>{throw S.abort(),C})),O=yield Promise.allSettled(L);(r=n.options.signal)==null||r.removeEventListener("abort",h),yield R.close();const T=O.flatMap(b=>b.status==="rejected"?[b.reason]:[]);if(T.length>0)throw(t=n.options.signal)!=null&&t.aborted?n.options.signal.reason:(a=T.find(b=>(b==null?void 0:b.name)!=="AbortError"))!=null?a:T[0]})}open(n){return d(this,null,function*(){const e=we(yield this.getMetadata(n)),r=yield this.sb.read(n,e);if(r)return r;const t=yield ve(n,""),a=we(yield this.getMetadata(t));return this.sb.read(t,a)})}getSize(n){return d(this,null,function*(){const e=we(yield this.getMetadata(n));return this.sb.getSize(n,e)})}getMetadata(n){return d(this,null,function*(){const e=yield this.readMetadata(n);if(e)return e;const r=yield this.sb.getSize(n);return r>0?{etag:Rt,originalSize:r,originalURL:""}:null})}readMetadata(n){return d(this,null,function*(){const e=yield this.sb.read(`${H}${n}`);if(!e)return null;try{return yield new Response(e).json()}catch{return null}})}list(){return d(this,null,function*(){const n=yield this.sb.list(),e={};for(const{key:t}of n)if(t.startsWith(H)){const a=yield this.sb.read(t);if(a){const s=yield new Response(a).json().catch(()=>null);e[t.slice(H.length)]=s}}const r=[];for(const{key:t,size:a}of n)t.startsWith(H)||r.push({name:t,size:a,metadata:e[t]||{originalSize:a,originalURL:"",etag:""}});return r})}clear(){return d(this,null,function*(){yield this.deleteMany(()=>!0)})}delete(n){return d(this,null,function*(){const e=yield this.getNameFromURL(n);yield this.deleteMany(r=>r.name===n||r.name===e)})}deleteMany(n){return d(this,null,function*(){const e=yield this.list();for(const r of e)n(r)&&(yield this.sb.delete(r.name),yield this.sb.delete(`${H}${r.name}`),yield this.sb.delete(`${H}${ee}${r.name}`))})}writeMetadata(n,e){return d(this,null,function*(){const r=new Blob([JSON.stringify(e)],{type:"text/plain"});yield this.sb.write(`${H}${n}`,r.stream())})}},kn=$t,ze=class extends Error{};function Be(n){return Object.fromEntries(Object.entries(n??{}).filter(([e])=>e.toLowerCase()!=="range"))}function Ge(n){return(n||"").replace(/[^A-Za-z0-9]/g,"")}function He(n){return!!n&&!n.startsWith("W/")}function be(n){var e;const r=/^bytes (\d+)-\d+\/(\d+|\*)$/.exec((e=n.headers.get("content-range"))!=null?e:"");return r?{start:parseInt(r[1],10),total:r[2]==="*"?0:parseInt(r[2],10)}:null}function ve(n,e){return d(this,null,function*(){const r=yield crypto.subtle.digest("SHA-1",new TextEncoder().encode(n)),a=Array.from(new Uint8Array(r)).map(s=>s.toString(16).padStart(2,"0")).join("");return`${e}${a}_${n.split("/").pop()}`})}var Pt=3,Se=class{constructor(n,e,r,t,a={}){p(this,"modelManager"),p(this,"url"),p(this,"mmprojUrl"),p(this,"draftUrl"),p(this,"loraUrls"),p(this,"size"),p(this,"files");var s;this.modelManager=n,this.url=e,this.mmprojUrl=r,this.draftUrl=a.draftUrl,this.loraUrls=(s=a.loraUrls)!=null?s:[],t?(this.files=this.getAllFiles(t),this.size=fe(this.files.map(o=>o.metadata.originalSize))):(this.files=[],this.size=0)}open(){return d(this,null,function*(){if(this.size===-1)throw new g("Model is deleted from the cache; Call ModelManager.downloadModel to re-download the model","load_error");const n=[];for(const e of this.files){const r=yield this.modelManager.cacheManager.open(e.name);if(!r)throw new Error(`Failed to open file ${e.name}; Hint: the model may be invalid, please refresh it`);n.push(r)}return n})}validate(){const n=this.getAllUrls().length;if(this.size===-1)return"deleted";if(this.size<16||this.files.length!==n)return"invalid";for(const e of this.files)if(!e.metadata||e.metadata.originalSize!==e.size)return"invalid";return"valid"}refresh(){return d(this,arguments,function*(n={}){var e;const r=this.getAllUrls(),t=r.map((c,f)=>({url:c,index:f}));this.modelManager.logger.debug("Downloading model files:",r);const a=(e=this.modelManager.params.parallelDownloads)!=null?e:Pt,s=yield this.getTotalDownloadSize(r),o=[],i=()=>d(this,null,function*(){for(;t.length>0;){const c=t.shift();if(!c)break;yield this.modelManager.cacheManager.download(c.url,B(A({},n),{metadataAdditional:{originalURL:c.url,mmprojURL:this.mmprojUrl,draftURL:this.draftUrl,loraURLs:this.loraUrls.length?this.loraUrls:void 0},progressCallback:({loaded:f})=>{var _;o[c.index]=f,(_=n.progressCallback)==null||_.call(n,{loaded:fe(o),total:s})}}))}}),l=[];for(let c=0;c<a;c++)l.push(i()),o.push(0);if(yield Promise.all(l),this.files=this.getAllFiles(yield this.modelManager.cacheManager.list()),this.files.length!==r.length)throw new Error(`Model file not found after download: ${this.url}`);this.size=this.files.reduce((c,f)=>c+f.metadata.originalSize,0)})}remove(){return d(this,null,function*(){this.files=this.getAllFiles(yield this.modelManager.cacheManager.list()),yield this.modelManager.cacheManager.deleteMany(n=>!!this.files.find(e=>e.name===n.name)),this.size=-1})}getAllUrls(){const n=[...Mn.parseModelUrl(this.url)];return this.mmprojUrl&&n.push(this.mmprojUrl),this.draftUrl&&n.push(this.draftUrl),n.push(...this.loraUrls),[...new Set(n)]}getAllFiles(n){const e=[];for(const r of this.getAllUrls()){const t=n.find(a=>a.metadata.originalURL===r);t&&e.push(t)}return e}getTotalDownloadSize(n){return d(this,null,function*(){const r=(yield Promise.all(n.map(t=>fetch(t,{method:"HEAD"})))).map(t=>Number(t.headers.get("content-length")||"0"));return fe(r)})}},Mn=class Nn{constructor(e={}){p(this,"cacheManager"),p(this,"params"),p(this,"logger"),this.cacheManager=e.cacheManager||new kn,this.params=e,this.logger=e.logger||console}static parseModelUrl(e){var r;if(Array.isArray(e))return e;const t=/-(\d{5})-of-(\d{5})\.gguf(?:\?.*)?$/,a=e.match(/\.gguf(\?.*)?$/),s=(r=a==null?void 0:a[1])!=null?r:"",o=e.match(t);if(!o)return[e];const i=e.replace(t,""),l=o[2];return Array.from({length:Number(l)},(f,_)=>(_+1).toString().padStart(5,"0")).map(f=>`${i}-${f}-of-${l}.gguf${s}`)}getModels(){return d(this,arguments,function*(e={}){var r;const t=yield this.cacheManager.list();let a=[];for(const s of t){if(!s.metadata.originalURL)continue;const o=Nn.parseModelUrl(s.metadata.originalURL),i=s.metadata.mmprojURL,l=o.length===1||o[0]===s.metadata.originalURL,c=s.metadata.originalURL===s.metadata.draftURL||!!((r=s.metadata.loraURLs)!=null&&r.includes(s.metadata.originalURL));l&&!c&&a.push(new Se(this,s.metadata.originalURL,i,t,{draftUrl:s.metadata.draftURL,loraUrls:s.metadata.loraURLs}))}return e.includeInvalid||(a=a.filter(s=>s.validate()==="valid")),a})}downloadModel(e){return d(this,arguments,function*(r,t={}){const a=de(r)?{url:r}:r;if(!ut(a.url))throw new g(`Invalid model URL: ${a.url}; URL must ends with ".gguf"`,"download_error");const s=new Se(this,a.url,a.mmprojUrl,void 0,{draftUrl:a.draftUrl,loraUrls:a.loraUrls});return s.validate()!=="valid"&&(yield s.refresh(t)),s})}getModelOrDownload(e){return d(this,arguments,function*(r,t={}){var a;const s=yield this.getModels(),o=(l,c)=>l.length===c.length&&l.every((f,_)=>f===c[_]),i=s.find(l=>{var c;return l.url===r.url&&l.mmprojUrl===r.mmprojUrl&&l.draftUrl===r.draftUrl&&o(l.loraUrls,(c=r.loraUrls)!=null?c:[])});return i?((a=t.progressCallback)==null||a.call(t,{loaded:i.size,total:i.size}),i):this.downloadModel(r,t)})}clear(){return d(this,null,function*(){yield this.cacheManager.clear()})}},Je={wasm:"https://cdn.jsdelivr.net/npm/@wllama/wllama-compat@4.0.0/wasm/wllama.wasm"};B(A({},console),{debug:()=>{}});var g=class extends Error{constructor(n,e="unknown_error"){super(n),p(this,"type"),this.type=e}},oe=class extends Error{constructor(){super("Operation aborted"),p(this,"name","AbortError")}},Ye=class extends Error{constructor(n,e){super(n),p(this,"name","RuntimeError"),p(this,"stack"),this.stack=e}},Ct=n=>{const e=new Int16Array(n.length);for(let a=0;a<n.length;a++)e[a]=Math.max(-1,Math.min(1,n[a]))*32767;const r=new Uint8Array(e.buffer);let t="";for(let a=0;a<r.length;a+=32768)t+=String.fromCharCode(...r.subarray(a,a+32768));return btoa(t)},Tt=8,It=20,Ft=class{constructor(n,e){this.proxy=n,this.reqId=e,p(this,"closed",!1),p(this,"pending",[]),p(this,"wakeUp",()=>{}),p(this,"sent",!1)}send(n){return d(this,null,function*(){if(!(yield this.proxy.wllamaAction("realtime_send",{_name:"rtsd_req",req_id:this.reqId,data_json:JSON.stringify(n)})).success)throw new g("Realtime session is closed","inference_error");this.sent=!0,this.wakeUp()})}appendAudio(n){return d(this,null,function*(){yield this.send({type:"input_audio_buffer.append",audio:Ct(n)})})}events(){return Ee(this,null,function*(){let n=0;for(;this.pending.length>0||!this.closed;){if(this.pending.length>0){yield this.pending.shift();continue}const e=yield new K(this.proxy.wllamaAction("get_result",{_name:"gres_req",req_id:this.reqId}));e.has_more||(this.closed=!0),this.sent&&(this.sent=!1,n=0),e.data_json?(n=0,this.pending.push(...JSON.parse(e.data_json))):++n>Tt&&(yield new K(new Promise(r=>{const t=setTimeout(r,It);this.wakeUp=()=>{clearTimeout(t),r()}})))}})}close(){return d(this,null,function*(){this.closed||(this.closed=!0,this.pending=[],this.wakeUp(),yield this.proxy.wllamaAction("cancel",{_name:"cncl_req",req_id:this.reqId}))})}},Sn=class Ae{constructor(e,r={}){p(this,"cacheManager"),p(this,"modelManager"),p(this,"compat",null),p(this,"proxy",null),p(this,"rpcWorkers",[]),p(this,"exitCount",0),p(this,"config"),p(this,"pathConfig"),p(this,"useMultiThread",!1),p(this,"nbThreads",1),p(this,"useEmbeddings",!1),p(this,"useRerank",!1),p(this,"loadedContextInfo",null),p(this,"seed"),p(this,"bosToken",-1),p(this,"eosToken",-1),p(this,"eotToken",-1),p(this,"eogTokens",new Set),p(this,"addBosToken",!1),p(this,"addEosToken",!1),p(this,"mediaMarker"),p(this,"chatTemplate"),p(this,"metadata"),p(this,"hasEncoder",!1),p(this,"decoderStartToken",-1),p(this,"chatTemplateKwargs",{});var t,a,s;if(ct(),!e)throw new g("AssetsPathConfig is required");this.pathConfig=e,this.config=r,this.cacheManager=(t=r.cacheManager)!=null?t:new kn,this.modelManager=(s=r.modelManager)!=null?s:new Mn({cacheManager:this.cacheManager,logger:(a=r.logger)!=null?a:console,parallelDownloads:r.parallelDownloads,allowOffline:r.allowOffline}),this.setCompat("default")}logger(){var e;return(e=this.config.logger)!=null?e:console}checkModelLoaded(){if(!this.isModelLoaded())throw new g("loadModel() is not yet called","model_not_loaded")}static getLibllamaVersion(){return me}setCompat(e,r){this.compat=e==="default"?Je:e}isModelLoaded(){return!!this.proxy&&!!this.metadata}getBOS(){return this.bosToken}getEOS(){return this.eosToken}getEOT(){return this.eotToken}isTokenEOG(e){return e===this.eosToken||e===this.eotToken||this.eogTokens.has(e)}getDecoderStartToken(){return this.decoderStartToken}getModelMetadata(){return this.checkModelLoaded(),this.metadata}isMultithread(){return this.checkModelLoaded(),this.useMultiThread}getNumThreads(){return this.checkModelLoaded(),this.useMultiThread?this.nbThreads:1}isEncoderDecoderArchitecture(){return this.checkModelLoaded(),this.hasEncoder}mustAddBosToken(){return this.checkModelLoaded(),this.addBosToken}mustAddEosToken(){return this.checkModelLoaded(),this.addEosToken}getChatTemplate(){var e;return this.checkModelLoaded(),(e=this.chatTemplate)!=null?e:null}isSupportWebGPU(){return Ue()}loadModelFromUrl(e){return d(this,arguments,function*(r,t={}){var a;const s=de(r)?{url:r}:r,i=((a=t.useCache)!=null?a:!0)?yield this.modelManager.getModelOrDownload(s,t):yield this.modelManager.downloadModel(s,t);return yield this.loadModel(i,t)})}loadModelFromHF(e){return d(this,arguments,function*(r,t={}){const a=yield Mt(r);return yield this.loadModelFromUrl(a,t)})}loadModel(e){return d(this,arguments,function*(r,t={}){var a,s,o,i,l,c,f,_,v,u,m,R,S;let h;if(r instanceof Se){const k=r;h=yield k.open();const j=k.draftUrl?k.files.findIndex(I=>I.metadata.originalURL===k.draftUrl):-1;if(j>=0){const[I]=h.splice(j,1);t=B(A({},t),{spec_draft_model:(a=t.spec_draft_model)!=null?a:I})}}else h=[...r];if(h.some(k=>k.size===0))throw new g("Input model (or splits) must be non-empty Blob or File","load_error");if(!this.pathConfig.default)throw new g('"default" is missing from pathConfig',"load_error");if(this.proxy)throw new g("Module is already initialized","load_error");const y=yield Fe(),w=Math.floor((navigator.hardwareConcurrency||1)/2),P=(s=t.n_threads)!=null?s:w;this.nbThreads=P,this.useMultiThread=y&&P>1;const x=((o=t.lora_adapters)!=null?o:[]).map(k=>A({},k)),D=x.flatMap(k=>k.blob?[k.blob]:[]);let N;try{N=yield ot(h,t.spec_draft_model instanceof Blob?t.spec_draft_model:void 0,D)}catch(k){throw new g(k.message,"load_error")}let q=0;const W=[...x.map(k=>{var j;const I=k.blob?`/models/${N.loras[q++].name}`:k.path;if(!I)throw new g("A LoRA adapter needs a path or a blob","load_error");return{path:I,scale:(j=k.scale)!=null?j:1}}),...N.loras.slice(D.length).map(k=>({path:`/models/${k.name}`,scale:1}))],L=this.getWorkerResources();t.n_gpu_layers===0?L.noWebGPU=!0:he()&&Ue()&&(L.compat||ce())&&this.logger().warn("WebGPU on Firefox is slower than on other browsers, due to a Firefox bug (https://bugzilla.mozilla.org/show_bug.cgi?id=1870699). wllama works around most of it, see https://github.com/ngxson/wllama/issues/296");const O=this.pickRpcWorkers(t,L),T=t.rpc_workers===void 0?this.autoRpcMemMax(N.llm,L):void 0;this.proxy=new pe(L,this.useMultiThread?P:0,(i=this.config.suppressNativeLog)!=null?i:!1,this.logger());let b=(l=t.log_level)!=null?l:2;this.config.suppressNativeLog&&(b=9999);const C=this.proxy,$=[],F=()=>d(this,null,function*(){if(this.proxy===C)yield this.exit();else{yield C.wllamaExit();for(const k of $)yield k.wllamaExit()}});let U;try{const k=yield this.startRpcWorkers(O,L,$);yield C.moduleInit(N.all,k),this.logger().debug("Calling wllamaStart...");const j=yield C.wllamaStart();if(!j.success)throw new g(`Error while calling start function, result = ${j}`);if(yield this.checkWasmVersion(j.version),this.logger().debug("Loading model..."),U=yield C.wllamaAction("load",{_name:"load_req",log_level:b,use_mmap:!ie(L.compat),use_mlock:!1,n_gpu_layers:(c=t.n_gpu_layers)!=null?c:99999,token_embd_on_gpu:(f=t.token_embd_on_gpu)!=null?f:!0,rpc_mem_max:T,n_ctx:(_=t.n_ctx)!=null?_:1024,n_threads:this.useMultiThread?P:1,n_ctx_auto:!1,mmproj_path:N.mmproj?`/models/${pn}`:void 0,model_paths:N.llm.map(I=>`models/${I.name}`),embeddings:t.embeddings,offload_kqv:t.offload_kqv,n_batch:t.n_batch,n_ubatch:t.n_ubatch,pooling_type:t.pooling_type,rope_scaling_type:t.rope_scaling_type,rope_freq_base:t.rope_freq_base,rope_freq_scale:t.rope_freq_scale,yarn_ext_factor:t.yarn_ext_factor,yarn_attn_factor:t.yarn_attn_factor,yarn_beta_fast:t.yarn_beta_fast,yarn_beta_slow:t.yarn_beta_slow,yarn_orig_ctx:t.yarn_orig_ctx,cache_type_k:t.cache_type_k,cache_type_v:t.cache_type_v,n_parallel:(v=t.n_parallel)!=null?v:4,kv_unified:(u=t.kv_unified)!=null?u:!0,flash_attn:t.flash_attn,swa_full:t.swa_full,chat_template:t.chat_template,jinja:t.jinja,reasoning:t.reasoning,image_min_tokens:t.image_min_tokens,image_max_tokens:t.image_max_tokens,warmup:t.warmup,no_kv_offload:t.no_kv_offload,mmproj_offload:t.mmproj_offload,cont_batching:t.cont_batching,n_keep:t.n_keep,ctx_shift:t.ctx_shift,cache_idle_slots:t.cache_idle_slots,n_cache_reuse:t.n_cache_reuse,lora_paths:W.length?W.map(I=>I.path):void 0,lora_scales:W.length?W.map(I=>{var M;return(M=I.scale)!=null?M:1}):void 0,lora_init_without_apply:t.lora_init_without_apply,spec_draft_model:N.draft?`/models/${_n}`:t.spec_draft_model,spec_draft_ngl:t.spec_draft_ngl,spec_draft_n_max:t.spec_draft_n_max,spec_draft_n_min:t.spec_draft_n_min,spec_draft_p_min:t.spec_draft_p_min,spec_draft_threads:t.spec_draft_threads,spec_draft_threads_batch:t.spec_draft_threads_batch,spec_type:(R=t.spec_type)!=null?R:(m=N.draft)==null?void 0:m.spec_type,spec_ngram_simple_size_n:t.spec_ngram_simple_size_n,spec_ngram_simple_size_m:t.spec_ngram_simple_size_m,spec_ngram_simple_min_hits:t.spec_ngram_simple_min_hits,spec_ngram_mod_n_min:t.spec_ngram_mod_n_min,spec_ngram_mod_n_max:t.spec_ngram_mod_n_max,spec_ngram_mod_n_match:t.spec_ngram_mod_n_match,kv_overrides_keys:t.kv_overrides?Object.keys(t.kv_overrides):void 0,kv_overrides_vals:t.kv_overrides?Object.values(t.kv_overrides):void 0,reasoning_budget_tokens:t.reasoning_budget_tokens,reasoning_budget_message:t.reasoning_budget_message,reasoning_format:t.reasoning_format,skip_chat_parsing:t.skip_chat_parsing,prefill_assistant:t.prefill_assistant}),!U.success&&!U.n_rpc_workers)throw new g("Failed to load model","load_error")}catch(k){throw yield F(),k}if(!U.success){this.logger().debug(`The model does not fit in one wasm instance, using ${U.n_rpc_workers} rpc workers`);const k=this.exitCount;if(yield F(),this.exitCount!==k+1)throw new g("exit() was called while the model was loading","load_error");return yield this.loadModel(h,B(A({},t),{rpc_workers:U.n_rpc_workers}))}const E=B(A({},U),{metadata:{}});for(let k=0;k<U.metadata_key.length;k++)E.metadata[U.metadata_key[k]]=U.metadata_val[k];this.seed=t.seed,this.bosToken=E.token_bos,this.eosToken=E.token_eos,this.eotToken=E.token_eot,this.useEmbeddings=!!t.embeddings,this.useRerank=t.pooling_type=="rank",this.metadata={hparams:{nVocab:E.n_vocab,nCtxTrain:E.n_ctx_train,nEmbd:E.n_embd,nLayer:E.n_layer},meta:E.metadata},this.hasEncoder=!!E.has_encoder,this.decoderStartToken=E.token_decoder_start,this.addBosToken=E.add_bos_token,this.addEosToken=E.add_eos_token,this.chatTemplate=E.metadata["tokenizer.chat_template"],this.loadedContextInfo=E,this.eogTokens=new Set(E.list_tokens_eog),this.mediaMarker=E.media_marker,this.chatTemplateKwargs=(S=t.default_template_kwargs)!=null?S:{},this.logger().debug({loadedCtxInfo:E})})}getLoadedContextInfo(){if(this.checkModelLoaded(),!this.loadedContextInfo)throw new g("Loaded context info is not available");return A({},this.loadedContextInfo)}createEmbedding(e){return d(this,null,function*(){if(this.checkModelLoaded(),!this.useEmbeddings)throw new g("Embeddings is not enabled. Please set it via LoadModelParams.embeddings");if(e.embd_normalize!==void 0&&(!Number.isInteger(e.embd_normalize)||e.embd_normalize<-1))throw new g("embd_normalize must be an integer >= -1","inference_error");const{input:r,files:t}=this.prepareEmbeddingInput(e.input),a=yield this.proxy.wllamaAction("embedding",{_name:"embd_req",data_json:JSON.stringify(B(A({},e),{input:r})),files:t.map(s=>new Uint8Array(s))});if(!a.success)throw new g(a.message||"Model failed to start inference","inference_error");return yield this.getResponse(e,!1,a.req_id)})}createRerank(e){return d(this,null,function*(){var r,t;if(this.checkModelLoaded(),!this.useEmbeddings||!this.useRerank)throw new g("Rerank is not enabled. Please set it via LoadModelParams: embeddings = true and pooling_type = rank");const a=(r=e.top_n)!=null?r:e.documents.length;let s=0;const o=[];for(let i=0;i<e.documents.length;i++){const l=yield this.proxy.wllamaAction("rerank",{_name:"rrnk_req",data_json:JSON.stringify({query:e.query,document:e.documents[i]})});if(!l.success)throw new g("Model failed to start reranking","inference_error");const{score:c,tokens_evaluated:f}=yield this.getSingleResult(l.req_id,"reranking");s+=f,o.push({index:i,score:c})}return o.sort((i,l)=>l.score-i.score),{model:(t=this.getModelMetadata().meta["general.name"])!=null?t:"",object:"list",usage:{prompt_tokens:s,total_tokens:s},results:o.slice(0,a).map(({index:i,score:l})=>({index:i,relevance_score:l}))}})}createSystemOne(e){return d(this,null,function*(){this.checkModelLoaded();const r=yield this.proxy.wllamaAction("systemone",{_name:"sys1_req",data_json:JSON.stringify(e)});if(!r.success)throw new g("Model failed to start systemone","inference_error");return yield this.getSingleResult(r.req_id,"systemone")})}createSpeech(e){return d(this,null,function*(){this.checkModelLoaded();const r=this.getSpeechChunks(e,this.proxy);if(e.stream)return r;try{for(var t=sn(r),a,s,o;a=!(s=yield t.next()).done;a=!1){const i=s.value;if(i.final)return{audio:i.audio,sample_rate:i.sample_rate}}}catch(i){o=[i]}finally{try{a&&(s=t.return)&&(yield s.call(t))}finally{if(o)throw o[0]}}throw new g("No speech result received","inference_error")})}createTranscription(e){return d(this,null,function*(){if(this.checkModelLoaded(),!this.supportInputModality("audio"))throw new g("Audio input is not supported by the loaded model","inference_error");if(e.stream&&e.onData)yield this.createCompletionImpl(e);else return e.stream?yield this.createCompletionGenerator(e):yield this.createCompletionImpl(B(A({},e),{stream:!1}))})}createRealtimeSession(){return d(this,arguments,function*(e={}){this.checkModelLoaded();const r=this.seed!==void 0?{seed:this.seed}:{},t=yield this.proxy.wllamaAction("realtime_start",{_name:"rtst_req",data_json:JSON.stringify(A(A({},r),e))});if(!t.success)throw new g(t.message||"Model failed to start realtime session","inference_error");return new Ft(this.proxy,t.req_id)})}createChatCompletion(e){return d(this,null,function*(){var r;if(Object.keys(this.chatTemplateKwargs).length>0&&(e=B(A({},e),{chat_template_kwargs:A(A({},this.chatTemplateKwargs),(r=e.chat_template_kwargs)!=null?r:{})})),e.stream&&e.onData)yield this.createCompletionImpl(e);else return e.stream?yield this.createCompletionGenerator(e):yield this.createCompletionImpl(B(A({},e),{stream:!1}))})}createCompletion(e){return d(this,null,function*(){if(e.stream&&e.onData)yield this.createCompletionImpl(e);else return e.stream?yield this.createCompletionGenerator(e):yield this.createCompletionImpl(B(A({},e),{stream:!1}))})}createCompletionImpl(e){return d(this,null,function*(){this.checkModelLoaded();const r=!!e.stream,t=!!e.messages,a=!!e.file,s={};this.seed!==void 0&&(s.seed=this.seed);let o=[];if(a){const l=e,{file:c}=l,f=Re(l,["file"]);o=[c];const _={};for(const v of["stream","max_tokens","temperature"])f[v]!==void 0&&(_[v]=String(f[v]));e=A(A({},f),_)}if(t){const l=this.prepareMultimodalInput(e);e=l.params,o=l.files}const i=yield this.proxy.wllamaAction("completion",{_name:"cmpl_req",is_chat:t,is_asr:a,data_json:JSON.stringify(A(A({},e),s)),files:o.map(l=>new Uint8Array(l))});if(!i.success)throw new g("Model failed to start inference","inference_error");return yield this.getResponse(e,r,i.req_id)})}createCompletionGenerator(e){return new Promise(r=>{const t=ft(a=>{this.createCompletionImpl(B(A({},e),{onData:s=>a(s)})).then(()=>a(void 0,!0)).catch(s=>a(void 0,!1,s))});r(t())})}supportInputModality(e){if(this.checkModelLoaded(),e==="image")return!!this.loadedContextInfo.has_image_input;if(e==="audio")return!!this.loadedContextInfo.has_audio_input;if(e==="video")return!!this.loadedContextInfo.has_video_input;throw new g("Unsupported modality: "+e,"unknown_error")}saveSlotState(e=0){return d(this,null,function*(){this.checkModelLoaded();const r=yield this.proxy.wllamaAction("slot_save",{_name:"slsv_req",id_slot:e});if(!r.success)throw new g(r.message||"Failed to save slot state","inference_error");return r.data})}restoreSlotState(e,r=0){return d(this,null,function*(){this.checkModelLoaded();const t=yield this.proxy.wllamaAction("slot_restore",{_name:"slrs_req",id_slot:r,data:e});if(!t.success)throw new g(t.message||"Failed to restore slot state","inference_error");return t.n_tokens})}tokenize(e){return d(this,arguments,function*(r,t={}){var a,s,o;this.checkModelLoaded();const i=yield this.proxy.wllamaAction("tokenize",{_name:"tokn_req",data_json:JSON.stringify({content:r,add_special:(a=t.addSpecial)!=null?a:!1,parse_special:(s=t.parseSpecial)!=null?s:!0,with_pieces:(o=t.withPieces)!=null?o:!1})});return JSON.parse(i.data_json).tokens})}detokenize(e){return d(this,null,function*(){this.checkModelLoaded();const r=yield this.proxy.wllamaAction("detokenize",{_name:"dtkn_req",data_json:JSON.stringify({tokens:e})});return JSON.parse(r.data_json).content})}exit(){return d(this,null,function*(){this.exitCount++;const e=this.proxy,r=this.rpcWorkers;this.proxy=null,this.rpcWorkers=[],yield e==null?void 0:e.wllamaExit();for(const t of r)yield t.wllamaExit()})}pickRpcWorkers(e,r){if(e.rpc_workers!==void 0){const t=e.rpc_workers;if(!Number.isInteger(t)||t<0||t>qe)throw new g(`rpc_workers must be an integer from 0 to ${qe}`,"load_error");if(e.rpc_workers>0&&!this.useMultiThread)throw new g("rpc_workers needs multi-thread, see the Cross-Origin headers in README","load_error");if(e.rpc_workers>0&&!ie(r.compat))throw new g(Ae.RPC_NEEDS_ASYNC_READ,"load_error");return e.rpc_workers}return 0}autoRpcMemMax(e,r){const t=e.reduce((a,s)=>a+s.blob.size,0);if(!(t<je.autoMinSize)){if(!ie(r.compat)){if(t>=an.maxFileSize)throw new g(Ae.RPC_NEEDS_ASYNC_READ,"load_error");return}return this.useMultiThread?je.mainMemMax:void 0}}startRpcWorkers(e,r,t){return d(this,null,function*(){var a;if(e<=0)return;const s=16*1024*1024,o=64,i=this.useMultiThread?this.nbThreads:0,l=[];for(let f=0;f<e;f++){const _=5001+f,v=new SharedArrayBuffer(o+2*s),u=new pe(B(A({},r),{noWebGPU:!0}),i,(a=this.config.suppressNativeLog)!=null?a:!1,this.logger());this.rpcWorkers.push(u),t.push(u),yield u.moduleInit([],{env:{},channels:[{port:_,sab:v,role:"server"}]}),yield u.rpcServe(_,Math.max(i,1)),l.push({port:_,sab:v,role:"client"})}return{env:{WLLAMA_RPC_SERVERS:l.map(f=>`127.0.0.1:${f.port}`).join(",")},channels:l}})}testBackendOps(){return d(this,arguments,function*(e=[]){var r;if(!this.pathConfig.default)throw new g('"default" is missing from pathConfig',"load_error");if(!(yield Fe()))throw new g("Multi-threading is required to run backend ops tests, but it is not supported in the current environment.");const t=new pe(this.getWorkerResources(),0,(r=this.config.suppressNativeLog)!=null?r:!1,this.logger());try{yield t.moduleInit([]);const a=yield t.wllamaStart();if(!a.success)throw new g(`Error while calling start function, result = ${a}`);const s=yield t.wllamaAction("test_backend_ops",{_name:"tbop_req",args:["test-backend-ops",...e]});return{retcode:s.retcode,success:s.success}}finally{yield t.wllamaExit()}})}_getDebugInfo(){return d(this,null,function*(){return this.checkModelLoaded(),yield this.proxy.wllamaDebug()})}jsonDecode(e){try{return JSON.parse(e)}catch{throw this.logger().error("Failed to parse JSON:",e),new g("Failed to parse model output","inference_error")}}replaceMedia(e,r){return e.map(t=>{if(t.type==="text")return t;if(!this.mediaMarker)throw new g("Media marker is undefined","inference_error");return r.push(t.data),{type:"text",text:this.mediaMarker}})}prepareMultimodalInput(e){const r=e.messages,t=[],a=[];for(const s of r)Array.isArray(s.content)?t.push(B(A({},s),{content:this.replaceMedia(s.content,a)})):t.push(s);return{params:B(A({},e),{messages:t}),files:a}}prepareEmbeddingInput(e){const r=[],t=i=>typeof i=="object"&&i!==null&&"type"in i&&(i.type==="text"||i.type==="image"),a=i=>Array.isArray(i)&&i.length>0&&i.every(t),s=i=>{if(i.some(c=>c.type==="text"&&typeof c.text!="string"))throw new g('Text input must contain a string in "text"',"inference_error");const l=this.replaceMedia(i,r).map(c=>c.text).join("");if(l.length===0)throw new g("Input content cannot be empty","inference_error");return l};let o=e;if(a(e)?o=s(e):Array.isArray(e)&&e.length>0&&e.every(a)&&(o=e.map(s)),r.length>0&&!this.supportInputModality("image"))throw new g("Image input is not supported by the loaded model","inference_error");return{input:o,files:r}}cancelRequest(e){return d(this,null,function*(){try{yield this.proxy.wllamaAction("cancel",{_name:"cncl_req",req_id:e})}catch(r){this.logger().warn("Failed to cancel request",e,r)}})}getSpeechChunks(e,r){return Ee(this,null,function*(){const t=e,{speaker_ref:a,abortSignal:s}=t,o=Re(t,["speaker_ref","abortSignal"]);if(s!=null&&s.aborted)throw new oe;if(this.proxy!==r)throw new g("The model of this speech stream is not loaded anymore","inference_error");const i=this.seed!==void 0?{seed:this.seed}:{},l=yield new K(r.wllamaAction("tts",{_name:"tts__req",data_json:JSON.stringify(A(A({},i),o)),files:a?[new Uint8Array(a)]:[]}));if(!l.success)throw new g(l.message||"Model failed to start speech generation","inference_error");const c=l.req_id,f=()=>d(this,null,function*(){this.proxy===r&&(yield this.cancelRequest(c))}),_=()=>void f();s==null||s.addEventListener("abort",_,{once:!0});let v=!1;try{for(;;){if(s!=null&&s.aborted)throw new oe;const u=yield new K(r.wllamaAction("get_result",{_name:"gres_req",req_id:c}));if(s!=null&&s.aborted)throw new oe;if(v=!u.has_more,u.data_json){const m=this.jsonDecode(u.data_json);if(u.is_error)throw new g(m.message||"Unknown speech error","inference_error");yield{audio:u.data_raw.slice().buffer,sample_rate:m.sample_rate,final:m.final}}if(v)return}}finally{s==null||s.removeEventListener("abort",_),v||(yield new K(f()))}})}getSingleResult(e,r){return d(this,null,function*(){let t=!1;try{for(;;){const a=yield this.proxy.wllamaAction("get_result",{_name:"gres_req",req_id:e}),s=a.data_json;if(s&&s.length>0){if(a.is_error){const o=this.jsonDecode(s);throw new g(o.message||`Unknown ${r} error`,"inference_error")}return t=!0,this.jsonDecode(s)}if(!a.has_more){t=!0;break}}throw new g(`No ${r} result received`,"inference_error")}finally{t||(yield this.cancelRequest(e))}})}getResponse(e,r,t){return d(this,null,function*(){var a,s;let o=null,i=!1;try{for(;;){if((a=e.abortSignal)!=null&&a.aborted)throw new oe;const l=yield this.proxy.wllamaAction("get_result",{_name:"gres_req",req_id:t}),c=l.data_json;if(!c||c.length===0){if(l.has_more)continue;i=!0;break}if(c=="null")continue;let f=this.jsonDecode(c);if(o=f,l.is_error)throw this.logger().error("Model returned an error:",f),new g(f.message||"Unknown inference error","inference_error");if(r){Array.isArray(f)||(f=[f]);for(const _ of f)(s=e.onData)==null||s.call(e,_),o=_}if(!l.has_more){i=!0;break}}}finally{i||(yield this.cancelRequest(t))}return o})}checkWasmVersion(e){return d(this,null,function*(){const r=a=>a==null?void 0:a.split("-").pop();if(r(e)===r(me))return;const t=`wasm file version (${e??"unknown"}) does not match the expected version (${me})`;if(this.config.skipVersionCheck){this.logger().warn(t);return}throw yield this.exit(),new g(`${t}. Use the wasm file from the same release, or set skipVersionCheck to ignore this error`,"version_mismatch")})}getWorkerResources(){const e={wasmPath:Ce(this.pathConfig.default),compat:!1};return(he()?!gn():ht())&&(this.compat?(this.compat.wasm===Je.wasm&&(this.logger().warn("Compatibility mode is activated, using resources from CDN. To use local resources, please refer to @wllama/wllama-compat package."),this.logger().warn("IMPORTANT: Performance will be significantly degraded in compatibility mode.")),e.wasmPath=Ce(this.compat.wasm),e.jsPath=this.compat.worker,e.compat=!0):this.logger().warn("Not using compat mode, the browser does not support JSPI or wasm relaxed SIMD: WebGPU and models over 4GB are disabled")),he()&&!ce()&&this.logger().warn('This version of Firefox does not support JSPI, WebGPU and models over 4GB are disabled. Consider updating it, or enabling "javascript.options.wasm_js_promise_integration" in "about:config".'),e}};p(Sn,"RPC_NEEDS_ASYNC_READ","The model does not fit in one wasm instance (4GB): rpc workers need a browser with JSPI, or the compat build (see setCompat)");var Ke=Sn;const Ut=1,qt=["monday","tuesday","wednesday","thursday","friday","saturday","sunday"];function Ve(n){if(!n)return null;const e=n.split("-");if(e.length!==3||e.some(o=>!/^\s*[+-]?\d+\s*$/.test(o)))throw new Error(`not an ISO date: ${n}`);const[r,t,a]=e.map(o=>parseInt(o,10)),s=new Date(Date.UTC(2e3,t-1,a));if(s.setUTCFullYear(r),s.getUTCFullYear()!==r||s.getUTCMonth()!==t-1||s.getUTCDate()!==a||r<1||r>9999)throw new Error(`not a valid date: ${n}`);return qt[(s.getUTCDay()+6)%7]+" "+n}function Y(n,e){if(n===void 0)throw new Error(`fixture has no "${e}"`);return n}function jt(n,e){const r=Y(n.mode,"mode"),t=r==="7d",a=n.waiting_card;return{v:Ut,mode:r,start:t?Ve(n.start_date):null,today:Ve(n.today),shifts:Y(n.shifts,"shifts").map(s=>({label:s.label===void 0?null:s.label,start:Y(s.start,"shifts[].start")})),posts:Y(n.posts,"posts").map(s=>Y(s.name,"posts[].name")),people:Y(n.people,"people").map(s=>Y(s.name,"people[].name")),waiting:a===void 0?null:a,command:e}}function Lt(n,e){return JSON.stringify(jt(n,e))}const Ot="/app/assets/wllama-DBdA1zH0.wasm",Dt="/app/assets/wllama-DfQuGly7.wasm",Qe="/app/assets/pyodide-314.0.8/pyodide.mjs",Wt="/app/assets/pyodide-314.0.8/pyodide.asm.mjs",zt="/app/assets/pyodide-314.0.8/pyodide.asm.wasm",Bt="/app/assets/pyodide-314.0.8/python_stdlib.zip",Gt="/app/assets/pyodide-314.0.8/pyodide-lock.json";function J(n){return new URL(n,self.location.href).href}function Xe(n){return J(n).replace(/[^/]*$/,"")}function Ht(){return J(Ot)}function Jt(){return J(Dt)}function Yt(){const n=Xe(zt);for(const[e,r]of[["pyodide.asm.mjs",Wt],["pyodide.mjs",Qe]])if(Xe(r)!==n||!J(r).endsWith("/"+e))throw new Error(`Pyodide file ${e} is not next to pyodide.asm.wasm (${J(r)} vs ${n})`);return{module:J(Qe),indexURL:n,stdLibURL:J(Bt),lockFileURL:J(Gt)}}const Ze="/home/pyodide/tumbleweed_planner";`${JSON.stringify(Ze)}${JSON.stringify(Ze)}`;function Kt(n){return n==null?"null":JSON.stringify(n)}const Vt=4;function Qt(n){const e=Number.isFinite(n)?Math.floor(n):1;return Math.max(1,Math.min(Vt,e-1))}function Xt(n){return new Worker("/app/assets/plannerWorker-BxcUj1cw.js",{type:"module",name:n==null?void 0:n.name})}const Zt=`Turn the command into forms JSON for this roster. The input is JSON with the roster, any card waiting for a reply, and the command. Output JSON only.
`,er=`{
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
`,ne={seed:42,temperature:0,maxTokens:600,contextSizes:[8192,4096]},nr=JSON.parse(er);function tr(n,e){return[{role:"system",content:Zt},{role:"user",content:Lt(n,e)}]}function en(n){return n instanceof Error?n.message:String(n)}function rr(n,e){const r=(t,a)=>{const s=`${t} ${a.map(o=>typeof o=="string"?o:JSON.stringify(o)).join(" ")}`;e(s),n.push(s),n.length>400&&n.splice(0,n.length-400)};return{debug:(...t)=>r("debug",t),log:(...t)=>r("log",t),warn:(...t)=>{r("warn",t),console.warn("[free-text model]",...t)},error:(...t)=>{r("error",t),console.error("[free-text model]",...t)}}}function sr(){const n=new Xt;let e=1;const r=new Map;let t;const a=new Promise((s,o)=>t={resolve:s,reject:o});return n.onmessage=s=>{const o=s.data;if(o.type==="ready")t.resolve();else if(o.type==="failed")t.reject(new Error(`planner did not start: ${o.message}`));else if(o.type==="result"){const i=r.get(o.id);if(r.delete(o.id),!i)return;o.ok?i.resolve(o.text):i.reject(new Error(`planner error: ${o.error}`))}},n.onerror=s=>{const o=new Error(`planner worker failed: ${s.message||"unknown error"}`);t.reject(o);for(const i of r.values())i.reject(o);r.clear()},n.postMessage({type:"init",urls:Yt()}),{ready:a,plan(s,o,i){const l=e++;return new Promise((c,f)=>{r.set(l,{resolve:c,reject:f}),n.postMessage({type:"plan",id:l,fixture:s,forms:o,answers:i})})},terminate(){n.terminate();const s=new Error("engine disposed");for(const o of r.values())o.reject(s);r.clear()}}}async function ar(){const n=navigator.gpu;if(!n)return null;try{const e=await n.requestAdapter();if(!e)return null;const r=e.info??{};return[r.vendor,r.architecture,r.description].filter(Boolean).join(" ")}catch{return null}}function An(){var e;const n=navigator;return((e=n.userAgentData)==null?void 0:e.mobile)??/Android|iPhone|iPad|iPod/i.test(n.userAgent??"")}async function nn(){const n=new URLSearchParams(self.location.search).get("gpu");return n==="0"||An()&&n!=="1"?null:ar()}function or(n){return typeof n=="object"&&n!==null&&!Array.isArray(n)&&Array.isArray(n.forms)}function cr(n){let e={phase:"idle"};const r=new Set;let t=null,a=null,s=null,o=null,i=0,l=Promise.resolve(),c=!1;const f=[];let _=[];const v=h=>{/model buffer size/.test(h)&&_.push(h)},u=h=>{e=h;for(const y of[...r])try{y(h)}catch(w){console.error(w)}},m=()=>{if(e.phase!=="ready"||!a||!s)throw new Error(`free-text engine is not ready (${e.phase})`);return{model:a,plan:s}};async function R(h,y=!1){var b,C;const w=()=>h!==i,P=xn(n.modelUrl,self.location.href),x=new Ke({default:Ht()},{logger:rr(f,v),allowOffline:!0,parallelDownloads:1});x.setCompat({wasm:Jt()}),a=x;let D=null;const N=await Rn(x.modelManager,P,Pn(Cn(),y),($,F,U)=>{w()||u({phase:"downloading",loadedBytes:$,totalBytes:F>0?F:null,...U?{updating:!0}:{}})},$=>{D=sr(),D.ready.catch(()=>{}),s=D,!w()&&u({phase:"downloading",loadedBytes:0,totalBytes:null,...$?{updating:!0}:{}})},void 0,se.url,c||$n()==="yes");if(w())return;if(N.kind!=="file"){if(a===x&&(a=null,await x.exit().catch(()=>{})),w())return;const $=N.kind==="needsConsent"?{phase:"needsConsent",slow:await nn()!==null?null:An()?"phone":"noGpu"}:{phase:"needsDownload"};if(w())return;t=null,u($);return}const q=N.model;if(!D)throw new Error("planner did not start");if(w())return;u({phase:"starting"});const W=await nn();let L=null,O=0;for(const $ of ne.contextSizes)try{_=[],await x.loadModel(q,{n_ctx:$,n_parallel:1,kv_unified:!1,seed:ne.seed,reasoning:!1,...W!==null?{}:{n_gpu_layers:0,n_threads:Qt(navigator.hardwareConcurrency)}}),O=$;break}catch(F){L=F,console.warn(`[free-text model] could not load with context ${$}: ${en(F)}`),await x.exit().catch(()=>{})}if(!O)throw L??new Error("model did not load");if(await D.ready,w())return;const T=_.some($=>!/\bCPU(_\w+)? +model buffer size/.test($));if(o={backend:T?"webgpu":"wasm",...T&&W?{gpu:W}:{},multiThread:x.isMultithread(),threads:x.getNumThreads(),nCtx:O,llamaCpp:Ke.getLibllamaVersion()},u({phase:"ready"}),!w())try{const $={url:q.url,size:q.size,etag:((C=(b=q.files[0])==null?void 0:b.metadata)==null?void 0:C.etag)??"",open:()=>q.open(),remove:()=>q.remove()};await Tn(x.modelManager,P,$,{url:se.url,bytes:se.bytes,sha256:se.sha256})}catch($){console.warn("[free-text model] could not remove old cached models",$)}}return Object.assign({status:()=>e,subscribe(h){return r.add(h),()=>r.delete(h)},load(h){if(e.phase==="ready")return Promise.resolve();if(h!=null&&h.consent&&(c=!0,En("yes")),t)return t;const y=i;return t=R(y,(h==null?void 0:h.ignoreSaveData)===!0).catch(async w=>{if(y!==i)return;const P=en(w);s==null||s.terminate(),s=null,await(a==null?void 0:a.exit().catch(()=>{})),a=null,t=null,u({phase:"error",message:P})}),t},parse(h,y){let w,P;try{w=m(),P=tr(h,y)}catch(N){return Promise.reject(N)}const x=async()=>{var b,C,$,F,U;const N=performance.now(),q=await w.model.createChatCompletion({messages:P,temperature:ne.temperature,seed:ne.seed,max_tokens:ne.maxTokens,response_format:{type:"json_schema",json_schema:{name:"forms",schema:nr,strict:!0}},cache_prompt:!0}),W=performance.now()-N,L=q.choices[0],O=((b=L==null?void 0:L.message)==null?void 0:b.content)??"";let T=null;try{const E=JSON.parse(O);T=or(E)?E:null}catch{T=null}return{raw:O,forms:T,ms:W,finishReason:(L==null?void 0:L.finish_reason)??null,promptTokens:(C=q.usage)==null?void 0:C.prompt_tokens,cachedTokens:(F=($=q.usage)==null?void 0:$.prompt_tokens_details)==null?void 0:F.cached_tokens,outputTokens:(U=q.usage)==null?void 0:U.completion_tokens}},D=l.then(x,x);return l=D.catch(()=>{}),D},async plan(h,y,w){const{plan:P}=m(),x=await P.plan(JSON.stringify(h),JSON.stringify(y),Kt(w));return JSON.parse(x)},async dispose(){i++,t=null,o=null,s==null||s.terminate(),s=null;const h=a;a=null,await(h==null?void 0:h.exit().catch(()=>{})),u({phase:"idle"})},info:()=>o},{nativeLog:()=>[...f]})}export{ne as MODEL_SETTINGS,tr as chatMessages,cr as createFreeTextEngine};
