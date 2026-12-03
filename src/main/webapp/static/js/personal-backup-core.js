/* Original MeTube local annotations portability. No database or arbitrary storage-key access. */
(function (root, factory) {
    'use strict';
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    if (root?.document) root.meTubePersonalBackupCore = api;
})(typeof window === 'undefined' ? null : window, function () {
    'use strict';
    const FORMAT = 'metube-personal-backup';
    const MAX_BYTES = 8 * 1024 * 1024, MAX_RECORDS = 1000, MAX_KEYS = 10000;
    const encoder = new TextEncoder();
    const prefixes = Object.freeze({ catalog: 'metube-catalog:v1:', notes: 'metube-watch-notes:v1:', segments: 'metube-segments:v1:' });
    function fail(code) { const error = new Error(code); error.code = code; throw error; }
    function id(value) {
        if (!['string','number'].includes(typeof value) || !/^[1-9][0-9]{0,15}$/.test(String(value)) || !Number.isSafeInteger(Number(value))) fail('IDENTITY');
        return String(value);
    }
    function exact(value, keys) {
        if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== keys.length || !keys.every(k => Object.hasOwn(value,k))) fail('FIELDS');
        return value;
    }
    function origin(value) {
        if (typeof value !== 'string' || value.length > 256) fail('ORIGIN');
        let url;
        try { url = new URL(value); } catch { fail('ORIGIN'); }
        if (!['http:','https:'].includes(url.protocol) || url.origin !== value || !['localhost','127.0.0.1','[::1]'].includes(url.hostname)) fail('ORIGIN');
        return value;
    }
    function keyFor(owner, type, media) {
        if (!Object.hasOwn(prefixes,type)) fail('TYPE');
        if (type === 'catalog') {
            if (media !== null) fail('MEDIA');
            return prefixes[type]+id(owner);
        }
        return prefixes[type]+id(owner)+':'+id(media);
    }
    function classify(key, owner) {
        if (typeof key !== 'string') return null;
        const who = id(owner);
        if (key === prefixes.catalog+who) return { type:'catalog', media:null };
        for (const type of ['notes','segments']) {
            const prefix = prefixes[type]+who+':';
            if (!key.startsWith(prefix)) continue;
            try { return {type,media:id(key.slice(prefix.length))}; } catch { return null; }
        }
        return null;
    }
    function validateRaw(type, raw, validators) {
        if (typeof raw !== 'string' || raw.length > MAX_BYTES || encoder.encode(raw).length > MAX_BYTES) fail('BYTE_LIMIT');
        const validator = validators?.[type];
        if (typeof validator !== 'function') fail('VALIDATOR_UNAVAILABLE');
        try { validator(raw); } catch { fail('INVALID_MODULE_DATA'); }
        return raw;
    }
    function browserValidators(root) {
        const validators = {};
        if (root.meTubeCatalogCore) validators.catalog = raw => root.meTubeCatalogCore.parseDocument(raw);
        if (root.meTubeWatchNotesCore) validators.notes = raw => root.meTubeWatchNotesCore.readSnapshot(raw);
        if (root.meTubeSegmentCore) validators.segments = raw => root.meTubeSegmentCore.parse(raw);
        // The segment module exports its exact public factory name; accept only that factory.
        if (!validators.segments && root.meTubeSegmentPlayerCore) validators.segments = raw => root.meTubeSegmentPlayerCore.parse(raw);
        return validators;
    }
    function validate(value, {owner,sourceOrigin,validators}) {
        exact(value,['format','version','owner','origin','createdAt','records']);
        if (value.format !== FORMAT || value.version !== 1) fail('FORMAT');
        const who=id(owner),site=origin(sourceOrigin);
        if (value.owner !== who || value.origin !== site) fail('SOURCE_MISMATCH');
        if (!Number.isSafeInteger(value.createdAt) || value.createdAt < 0) fail('TIMESTAMP');
        if (!Array.isArray(value.records) || value.records.length > MAX_RECORDS) fail('RECORD_LIMIT');
        const seen=new Set();
        const records=value.records.map(row=>{
            exact(row,['type','media','raw']);
            const media=row.type==='catalog'?null:id(row.media);
            if (row.type==='catalog' && row.media!==null) fail('MEDIA');
            const key=keyFor(who,row.type,media);
            if (seen.has(key)) fail('DUPLICATE');seen.add(key);
            return {type:row.type,media,raw:validateRaw(row.type,row.raw,validators)};
        });
        const clean={format:FORMAT,version:1,owner:who,origin:site,createdAt:value.createdAt,records};
        if (encoder.encode(JSON.stringify(clean)).length > MAX_BYTES) fail('BYTE_LIMIT');
        return clean;
    }
    function read(storage,key) {
        try { const value=storage.getItem(key); if(value!==null&&typeof value!=='string') fail('STORAGE'); return value; }
        catch { fail('STORAGE'); }
    }
    function collect(storage, options) {
        const who=id(options.owner),site=origin(options.sourceOrigin);
        let length;
        try { length=storage.length; } catch { fail('STORAGE'); }
        if (!Number.isSafeInteger(length)||length<0||length>MAX_KEYS) fail('KEY_LIMIT');
        const selected=[];
        for(let i=0;i<length;i++){
            let key;
            try { key=storage.key(i); } catch { fail('STORAGE'); }
            const info=classify(key,who);
            if(info) selected.push({key,...info});
        }
        if(selected.length>MAX_RECORDS)fail('RECORD_LIMIT');
        if(new Set(selected.map(x=>x.key)).size!==selected.length)fail('STORAGE_CHANGED');
        selected.sort((a,b)=>a.key<b.key?-1:a.key>b.key?1:0);
        const records=[];let total=0;
        for(const {key,type,media} of selected){
            const raw=read(storage,key);
            if(raw===null)fail('STORAGE_CHANGED');
            validateRaw(type,raw,options.validators);
            total+=encoder.encode(JSON.stringify({type,media,raw})).length+1;
            if(total>MAX_BYTES)fail('BYTE_LIMIT');
            records.push({type,media,raw});
        }
        // Detect observed concurrent changes, but localStorage is not a transactional database.
        try{if(storage.length!==length)fail('STORAGE_CHANGED');}catch{fail('STORAGE_CHANGED');}
        for(const row of records)if(read(storage,keyFor(who,row.type,row.media))!==row.raw)fail('STORAGE_CHANGED');
        return validate({format:FORMAT,version:1,owner:who,origin:site,createdAt:options.now??Date.now(),records},options);
    }
    function parse(raw,options) {
        if(typeof raw!=='string'||raw.length>MAX_BYTES||encoder.encode(raw).length>MAX_BYTES)fail('BYTE_LIMIT');
        let value;
        try{value=JSON.parse(raw.replace(/^\uFEFF/,''));}catch{fail('JSON');}
        return validate(value,options);
    }
    function serialize(value,options){return JSON.stringify(validate(value,options));}
    function preview(storage,value,options){
        const document=validate(value,options), counts={missing:0,identical:0,conflicts:0},groups={};
        for(const row of document.records){
            const key=keyFor(document.owner,row.type,row.media), previous=read(storage,key);
            const state=previous===null?'missing':previous===row.raw?'identical':'conflicts';
            counts[state]++;
            groups[row.type]??={missing:0,identical:0,conflicts:0};groups[row.type][state]++;
        }
        return {counts,groups};
    }
    function restoreMissing(storage,value,options){
        // Never replace or delete existing keys. Validate every record before making any write.
        const document=validate(value,options);
        if(options.confirmSameLibrary!==true)fail('CONFIRM_LIBRARY');
        const initial=preview(storage,document,options);
        const result={written:0,identical:0,conflicts:0,unprocessed:0,failed:false,initial:initial.counts};
        for(let i=0;i<document.records.length;i++){
            const row=document.records[i], key=keyFor(document.owner,row.type,row.media);
            try{
                if(options.current && !options.current())fail('STALE_SESSION');
                const previous=read(storage,key);
                if(previous===row.raw){result.identical++;continue;}
                if(previous!==null){result.conflicts++;continue;}
                storage.setItem(key,row.raw);
                if(read(storage,key)!==row.raw)fail('STORAGE_CHANGED');
                result.written++;
            }catch{
                result.failed=true;result.unprocessed=document.records.length-i;break;
            }
        }
        return result;
    }
    return Object.freeze({FORMAT,MAX_BYTES,MAX_RECORDS,id,origin,keyFor,classify,browserValidators,validate,collect,parse,serialize,preview,restoreMissing});
});
