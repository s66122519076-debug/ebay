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
    const query = (p.get('q') || '').trim();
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
    const items = [];
    let cursor = offset, total = null, more = true;
    // Subconditions are returned by getItem, not by the search filter.
    // Scan a bounded number of upstream pages and resume at the next candidate.
    for (let batch = 0; batch < (checks.length ? 3 : 1) && more && items.length < limit && cursor < 10000; batch++) {
      const start = Math.floor(cursor / limit) * limit;
      const skip = cursor - start;
      const params = new URLSearchParams({ limit: String(limit), offset: String(start) });
      if (!image) params.set('q', query);
      if (category) params.set('category_ids', category);
      if (!image && sort !== 'BEST_MATCH') params.set('sort', sort);
      if (filters.length) params.set('filter', filters.join(','));
      const payload = await browseGet('/buy/browse/v1/item_summary/' + (image ? 'search_by_image' : 'search') + '?' + params, market, image ? { image } : undefined);
      const candidates = payload.itemSummaries || [];
      total = Math.min(payload.total ?? start + candidates.length, 10000);
      const shaped = candidates.map(item => shapeSummary(item, market));
      if (!checks.length) {
        items.push(...shaped.slice(skip, Math.min(limit, skip + cap - offset)));
        cursor = start + skip + items.length;
        more = cursor < total && cursor < cap;
        break;
      }
      const details = new Array(shaped.length);
      let next = skip;
      await Promise.all(Array.from({ length: 4 }, async () => {
        while (next < shaped.length) {
          const i = next++, item = shaped[i];
          try {
            const id = candidates[i].itemId;
            if (id) details[i] = await browseGet('/buy/browse/v1/item/' + encodeURIComponent(id), market);
          } catch (error) {
            // Never silently treat an API failure as a matching grade.
            details[i] = null;
          }
        }
      }));
      cursor = start + skip;
      for (let i = skip; i < shaped.length && items.length < limit; i++) {
        cursor = start + i + 1;
        const detail = details[i];
        if (!detail) continue;
        const ds = detail.conditionDescriptors || [];
        const matches = checks.every(check => ds.some(d => descriptorKind(d.name) === check.kind &&
          (d.values || []).some(v => canonical(v.content) === canonical(check.name))));
        if (matches) items.push({ ...shaped[i], conditionDescriptors: ds,
          soldQuantity: shaped[i].soldQuantity ?? detail.estimatedAvailabilities?.[0]?.estimatedSoldQuantity });
      }
      more = cursor < total;
      if (candidates.length <= skip) { more = false; break; }
    }
    if (!checks.length && !image) {
      // Keep existing sales and fitment enrichment for keyword results.
      items.splice(0, items.length, ...await enrichListingMetrics(items, market));
    }
    return { items, total: checks.length ? null : total, nextOffset: more && cursor < 10000 && (!checks.length || cursor < 10000) ? cursor : null,
      marketMedian: marketMedian(items), scanned: checks.length ? cursor - offset : undefined };
  }
  return { policy, readImage, search };
}
