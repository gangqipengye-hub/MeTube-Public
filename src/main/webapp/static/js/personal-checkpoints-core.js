/* Explicit immutable server checkpoints for the existing validated personal backup format. */
(function(root,factory){
    'use strict';
    const api=factory();
    if(typeof module==='object'&&module.exports)module.exports=api;
    if(root?.document)root.meTubeCheckpointCore=api;
})(typeof window==='undefined'?null:window,function(){
    'use strict';
    const MAX_BYTES=2*1024*1024,MAX_CHECKPOINTS=5,encoder=new TextEncoder();
    function fail(code){const error=Error(code);error.code=code;throw error;}
    const id=value=>{if(!Number.isSafeInteger(value)||value<=0)fail('IDENTITY');return value;};
    function label(raw){
        if(typeof raw!=='string')fail('LABEL');const value=raw.trim();
        if(!value||value.length>100||/[\x00-\x1f\x7f-\x9f]/.test(value))fail('LABEL');
        for(let i=0;i<value.length;i++){
            const ch=value.charCodeAt(i);
            if(ch>=0xd800&&ch<=0xdbff){const low=value.charCodeAt(++i);if(!(low>=0xdc00&&low<=0xdfff))fail('LABEL');}
            else if(ch>=0xdc00&&ch<=0xdfff)fail('LABEL');
        }
        return value;
    }
    function digest(value){if(typeof value!=='string'||!(/^[a-f0-9]{64}$/.test(value)))fail('DIGEST');return value;}
    function bytes(raw){
        if(typeof raw!=='string'||!raw.length||raw.length>MAX_BYTES)fail('SIZE');
        const encoded=encoder.encode(raw);if(encoded.byteLength>MAX_BYTES)fail('SIZE');return encoded;
    }
    async function hash(raw,cryptoImpl=globalThis.crypto){
        if(typeof cryptoImpl?.subtle?.digest!=='function')fail('CRYPTO');
        const encoded=bytes(raw),result=new Uint8Array(await cryptoImpl.subtle.digest('SHA-256',encoded));
        if(result.length!==32)fail('CRYPTO');
        return [...result].map(value=>value.toString(16).padStart(2,'0')).join('');
    }
    function summary(value){
        if(!value||typeof value!=='object'||Array.isArray(value))fail('RESPONSE');
        if(!Number.isSafeInteger(value.bytes)||value.bytes<=0||value.bytes>MAX_BYTES)fail('SIZE');
        if(typeof value.createdAt!=='string'||value.createdAt.length>64||!/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?$/.test(value.createdAt))fail('RESPONSE');
        return {id:id(value.id),label:label(value.label),sha256:digest(value.sha256),bytes:value.bytes,createdAt:value.createdAt};
    }
    function list(value){
        if(!Array.isArray(value)||value.length>MAX_CHECKPOINTS)fail('RESPONSE');
        const rows=value.map(summary);if(new Set(rows.map(row=>row.id)).size!==rows.length)fail('RESPONSE');return rows;
    }
    async function prepare({backup,storage,options,name,cryptoImpl}){
        const title=label(name),data=backup.collect(storage,options),raw=backup.serialize(data,options),length=bytes(raw).byteLength;
        return {label:title,raw,bytes:length,sha256:await hash(raw,cryptoImpl),recordCount:data.records.length};
    }
    function createRequest(value){
        const name=label(value.label),sha=digest(value.sha256);
        if(bytes(value.raw).byteLength!==value.bytes)fail('SIZE');
        const encoded=btoa(String.fromCharCode(...encoder.encode(name))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
        return {path:'/personal-checkpoints',method:'POST',headers:{'X-MeTube-Checkpoint-Label':encoded,'X-MeTube-Checkpoint-Sha256':sha},body:value.raw};
    }
    function verifyCreated(expected,value){
        const row=summary(value);
        if(row.label!==expected.label||row.sha256!==expected.sha256||row.bytes!==expected.bytes)fail('RESPONSE');return row;
    }
    async function verifyDetail(expected,value,{backup,options,cryptoImpl}){
        const previous=summary(expected),actual=summary(value?.summary);
        for(const field of ['id','label','sha256','bytes','createdAt'])if(previous[field]!==actual[field])fail('STALE');
        if(bytes(value.raw).byteLength!==actual.bytes||await hash(value.raw,cryptoImpl)!==actual.sha256)fail('DIGEST');
        // The server stores opaque bytes, never interprets module data. Before restoring,
        // the browser validates the full original schema, owner, origin and every module.
        const document=backup.parse(value.raw,options);
        return {summary:actual,document};
    }
    function deleteRequest(value){const row=summary(value);return {path:'/personal-checkpoints/'+row.id,method:'DELETE',body:JSON.stringify({sha256:row.sha256})};}
    return Object.freeze({MAX_BYTES,MAX_CHECKPOINTS,id,label,digest,bytes,hash,summary,list,prepare,createRequest,verifyCreated,verifyDetail,deleteRequest});
});
