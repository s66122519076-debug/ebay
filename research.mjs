import { upstreamTcgQuery } from './tcg-search.mjs';
// eBay Browse search and trading-card condition policies.
export function createResearch({ browseGet, shapeSummary, enrichListingMetrics, marketMedian, ApiError, marketIds }) {
  const policies = new Map();
  const fail = message => { throw new ApiError(400, message); };
  const canonical = value => String(value ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const descriptorKind = name => {
    const n = canonical(name);
    if (n.includes('grader')) return 'grader';
    if (n === 'grade' || n === 'cardgrade') return 'grade';
    if (n.includes('cardcondition') || n === 'condition') return 'cardCondition';
    return '';
  };
  async function policy(market, category) {
    if (!marketIds.has(market) || !/^\d{1,12}$/.test(category || '')) fail('Choose a marketplace and valid category ID.');
    const key = market + ':' + category;
    const entry = policies.get(key);
    if (entry && entry.expires > Date.now()) return entry.value;
    const params = new URLSearchParams({ filter: 'categoryId:{' + category + '}' });
    const data = await browseGet('/sell/metadata/v1/marketplace/' + market + '/get_item_condition_policies?' + params, market);
    const found = data.itemConditionPolicies?.find(p => p.categoryId === category);
    const value = {};
    for (const condition of found?.itemConditions || []) {
      if (!['2750', '4000'].includes(condition.conditionId)) continue;
      value[condition.conditionId] = (condition.conditionDescriptors || []).flatMap(d => {
        const kind = descriptorKind(d.conditionDescriptorName);
        if (!kind || !d.conditionDescriptorValues?.length) return [];
        return [{ id: d.conditionDescriptorId, name: d.conditionDescriptorName, kind,
          values: d.conditionDescriptorValues.map(v => ({ id: v.conditionDescriptorValueId, name: v.conditionDescriptorValueName,
            constraints: v.conditionDescriptorValueConstraints || [] })) }];
      });
    }
    if (policies.size >= 100) policies.delete(policies.keys().next().value);
    policies.set(key, { value, expires: Date.now() + 3600000 });
    return value;
  }
  async function readImage(req) {
    const max = 3000000;
    if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] || '')) fail('Expected JSON image data.');
    if (Number(req.headers['content-length'] || 0) > max) throw new ApiError(413, 'Image is too large.');
    let size = 0;
    const chunks = [];
    for await (const chunk of req) {
      size += chunk.length;
      if (size > max) throw new ApiError(413, 'Image is too large.');
      chunks.push(chunk);
    }
    let image;
    try { image = JSON.parse(Buffer.concat(chunks).toString()).image; } catch { fail('Invalid image data.'); }
    if (typeof image !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(image)) fail('Invalid image data.');
    const bytes = Buffer.from(image, 'base64');
    const jpeg = bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
    const png = bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
    if ((!jpeg && !png) || bytes.length > 2200000) fail('Use a JPEG or PNG image under 2.2 MB.');
    return image;
  }
  async function search(url, image) {
    const p = url.searchParams;
    const market = p.get('market') || 'EBAY_US';
    if (!marketIds.has(market)) fail('Unsupported marketplace.');
    const rawQuery = (p.get('q') || '').trim();
    const isTcg = p.get('researchMode') === 'tcg';
    const query = isTcg ? upstreamTcgQuery(rawQuery) : rawQuery;
    if (!image && (query.length < 2 || query.length > 120)) fail('Enter a keyword of 2–120 characters.');
    const limit = Number(p.get('limit') || 12);
    const offset = Number(p.get('offset') || 0);
    const cap = Number(p.get('cap') || 10000);
    if (![6,12,24].includes(limit) || !Number.isInteger(offset) || offset < 0 || offset > 9999 ||
        !Number.isInteger(cap) || cap < 1 || cap > 10000) fail('Invalid pagination.');
    const category = p.get('categoryId') || '';
    if (category && !/^\d{1,12}$/.test(category)) fail('Invalid category ID.');
    const sort = p.get('sort') || 'BEST_MATCH';
    if (!['BEST_MATCH','price','-price'].includes(sort)) fail('Invalid sort.');
    const min = p.get('minPrice') || '', max = p.get('maxPrice') || '';
    for (const v of [min,max]) if (v && (!/^\d+(\.\d{1,2})?$/.test(v) || Number(v) <= 0)) fail('Invalid price.');
    if (min && max && Number(min) > Number(max)) fail('Minimum price exceeds maximum.');
    const condition = p.get('condition') || '';
    if (condition && !['NEW','USED','LIKE_NEW','VERY_GOOD','GOOD','ACCEPTABLE'].includes(condition)) fail('Invalid condition.');
    const tcg = p.get('tcg') || '';
    if (tcg && (!category || !['2750','4000','3000'].includes(tcg))) fail('Choose a TCG category and condition.');
    const selected = {};
    for (const kind of ['grader','grade','cardCondition']) if (p.get(kind)) selected[kind] = p.get(kind);
    let checks = [];
    if (Object.keys(selected).length) {
      if (!tcg) fail('Choose a TCG condition first.');
      const descriptors = (await policy(market, category))[tcg] || [];
      checks = Object.entries(selected).map(([kind,id]) => {
        const descriptor = descriptors.find(d => d.kind === kind);
        const value = descriptor?.values.find(v => v.id === id);
        if (!value) fail('This card condition is unavailable for the selected category.');
        return { kind, name: value.name };
      });
    }
    const filters = [];
    if (tcg) filters.push('conditionIds:{' + tcg + '}');
    else if (condition) filters.push('conditions:{' + condition + '}');
    if (min || max) filters.push('price:[' + (min || '*') + '..' + (max || '*') + ']');
    const take = Number(p.get('take') || limit);
    if (!Number.isInteger(take) || take < 1 || take > limit) fail('Invalid page size.');
    const scanTake = isTcg && !image ? limit : take;
    const items = [];
    let cursor = offset, total = null, detailFailures = 0, firstDetailError;
    // Offsets refer to upstream candidates. A bounded scan can return a
    // continuation even when no candidates matched this batch.
    const upstreamLimit = checks.length ? 24 : limit;
    const scanCap = isTcg ? 10000 : cap;
    const start = Math.floor(cursor / upstreamLimit) * upstreamLimit;
    const skip = cursor - start;
    const params = new URLSearchParams({ limit: String(upstreamLimit), offset: String(start) });
    if (!image) params.set('q', query);
    if (category) params.set('category_ids', category);
    if (!image && sort !== 'BEST_MATCH') params.set('sort', sort);
    if (filters.length) params.set('filter', filters.join(','));
    const payload = await browseGet('/buy/browse/v1/item_summary/' + (image ? 'search_by_image' : 'search') + '?' + params, market, image ? { image } : undefined);
    const candidates = payload.itemSummaries || [];
    total = Math.min(payload.total ?? start + candidates.length, 10000);
    const shaped = candidates.map((item,index) => ({ ...shapeSummary(item, market), ...(isTcg && !image ? { _researchOffset: start+index } : {}) }));
    if (!checks.length) {
      items.push(...shaped.slice(skip, Math.min(skip + scanTake, skip + Math.max(0, scanCap - offset))));
      cursor = start + skip + items.length;
    } else {
      cursor = start + skip;
      // Browse search summaries may already contain the structured condition
      // descriptors needed for grader/grade filtering. Reuse them first and
      // request item details only for unresolved candidates. Keep source order
      // so pagination cursors never skip candidates.
      const summaryConditionMatches = candidate => {
        const descriptors = candidate.conditionDescriptors || [];
        if (!descriptors.length) return null;
        const matches = checks.every(check => descriptors.some(d => {
          const name = d.name || d.conditionDescriptorName || '';
          const values = d.values || d.conditionDescriptorValues || [];
          return descriptorKind(name) === check.kind &&
            values.some(v => canonical(v.content ?? v.name ?? v.conditionDescriptorValueName) === canonical(check.name));
        }));
        return { matches, descriptors };
      };
      for (let i = skip; i < candidates.length && items.length < scanTake; i += 8) {
        const end = Math.min(i + 8, candidates.length);
        const summaries = candidates.slice(i, end).map(summaryConditionMatches);
        const unresolved = [];
        for (let k = 0; k < summaries.length; k++) if (!summaries[k]) unresolved.push(k);
        const detailResults = await Promise.all(unresolved.map(async k => {
          const candidate = candidates[i + k];
          try {
            return candidate.itemId
              ? await browseGet('/buy/browse/v1/item/' + encodeURIComponent(candidate.itemId), market)
              : null;
          } catch (error) {
            detailFailures++;
            firstDetailError ||= error;
            return null;
          }
        }));
        if (unresolved.length && detailResults.every(detail => !detail) && firstDetailError) throw firstDetailError;
        const detailsByIndex = new Map(unresolved.map((k, n) => [k, detailResults[n]]));
        for (let j = i; j < end && items.length < scanTake; j++) {
          cursor = start + j + 1;
          const summary = summaries[j - i];
          if (summary) {
            if (summary.matches) items.push({
              ...shaped[j],
              conditionDescriptors: summary.descriptors,
              localizedAspects: candidates[j].localizedAspects || [],
              soldQuantity: shaped[j].soldQuantity,
            });
            continue;
          }
          const detail = detailsByIndex.get(j - i);
          if (!detail) continue;
          const ds = detail.conditionDescriptors || [];
          const matches = checks.every(check => ds.some(d => descriptorKind(d.name || d.conditionDescriptorName) === check.kind &&
            (d.values || d.conditionDescriptorValues || []).some(v => canonical(v.content ?? v.name ?? v.conditionDescriptorValueName) === canonical(check.name))));
          if (matches) items.push({
            ...shaped[j],
            conditionDescriptors: ds,
            localizedAspects: detail.localizedAspects || [],
            detailVerified: true,
            soldQuantity: shaped[j].soldQuantity ?? detail.estimatedAvailabilities?.[0]?.estimatedSoldQuantity,
          });
        }
      }
    }
    const more = candidates.length > skip && cursor < total && cursor < 10000 && (checks.length > 0 || cursor < scanCap);
    return { items, total: checks.length || isTcg ? null : total, nextOffset: more ? cursor : null,
      marketMedian: null,
      medianUnavailableReason: 'Broad eBay search candidates are not an exact card identity and are excluded from market median calculations.',
      scanned: checks.length ? cursor - offset : undefined, detailFailures };
  }
  return { policy, readImage, search };
}

