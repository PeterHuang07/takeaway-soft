function makeCloudStore(db) {
  const orders = db.collection('orders');
  const cmd = db.command;

  async function get(id) {
    const result = await orders.where({_id: id}).limit(1).get();
    return result.data[0] || null;
  }

  return {
    get,
    async insertOnce(order) {
      try {
        await orders.add({data: order});
        return order;
      } catch (error) {
        const existing = await get(order._id);
        if (existing) return existing;
        throw error;
      }
    },
    async list({scope, actor, cursor, limit, now}) {
      const filter = scope === 'open'
        ? {status: 'PENDING', deadlineAt: cmd.gt(now)}
        : cmd.or([{ownerId: actor}, {assigneeId: actor}]);
      const where = cursor ? cmd.and([filter, {_id: cmd.gt(cursor)}]) : filter;
      const result = await orders.where(where).orderBy('_id', 'asc').limit(limit).get();
      return result.data;
    },
    async history({pickupPoint, dropoffPoint}) {
      const result = await orders.where({pickupPoint, dropoffPoint, status:'COMPLETED'})
        .field({pickedUpAt:true,completedAt:true}).orderBy('completedAt','desc').limit(50).get();
      return result.data;
    },
    async mutate(id, decide) {
      // Documents are not deleted by the order API. A plain query lets us
      // distinguish a missing ID before the SDK's transactional doc.get().
      if (!await get(id)) return decide(null).data;
      return db.runTransaction(async transaction => {
        const ref = transaction.collection('orders').doc(id);
        const {data: order} = await ref.get();
        const result = decide(order);
        if (result.patch) await ref.update({data: result.patch});
        return result.data;
      });
    },
  };
}

module.exports = {makeCloudStore};
