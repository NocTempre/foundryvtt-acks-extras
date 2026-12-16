export interface AcksSystemData {
  Actor: {
    character: {
      _schemaVersion: number | null;
      isNew: boolean;
      retainer: {
        enabled: boolean;
        loyalty: number | null;
        wage: string;
        managerid: string;
        category: string;
        quantity: number | null;
      };
      hp: {
        hd: string;
        value: number | null;
        max: number | null;
        bhr: string;
      };
      ac: {
        value: number | null;
        mod: number | null;
      };
      damage: {
        mod: {
          missile: number | null;
          melee: number | null;
        };
      };
      attack: {
        throw: number | null;
        mod: {
          missile: number | null;
          melee: number | null;
        };
      };
      movement: {
        base: number | null;
        mod: number | null;
        value: string;
      };
      initiative: {
        value: number | null;
        mod: number | null;
      };
      surprise: {
        surpriseothers: number | null;
        avoidsurprise: number | null;
      };
      saves: {
        paralysis: {
          value: number | null;
        };
        death: {
          value: number | null;
        };
        blast: {
          value: number | null;
        };
        implements: {
          value: number | null;
        };
        spell: {
          value: number | null;
        };
      };
      save: {
        mod: number | null;
      };
      spells: {
        1: {
          max: number | null;
        };
        2: {
          max: number | null;
        };
        3: {
          max: number | null;
        };
        4: {
          max: number | null;
        };
        5: {
          max: number | null;
        };
        6: {
          max: number | null;
        };
        enabled: boolean;
      };
      config: {
        movementAuto: boolean;
      };
      henchmenList: Array<string>;
      details: {
        biography: string;
        morale: number | null;
        notes: string;
        class: string;
        title: string;
        alignment: string;
        level: number | null;
        casterlevel: number | null;
        age: number | null;
        fatepoints: number | null;
        xp: {
          share: number | null;
          next: number | null;
          value: number | null;
          bonus: number | null;
        };
      };
      movementacks: {
        exploration: number | null;
        combat: number | null;
        chargerun: number | null;
        expedition: number | null;
        stealth: number | null;
        climb: number | null;
      };
      adventuring: {
        dungeonbashing: number | null;
        climb: number | null;
        listening: number | null;
        searching: number | null;
        trapbreaking: number | null;
      };
      fight: {
        healingrate: string;
        mortalwounds: number | null;
        cleaves: number | null;
      };
      scores: {
        str: {
          value: number | null;
        };
        int: {
          value: number | null;
        };
        wis: {
          value: number | null;
        };
        dex: {
          value: number | null;
        };
        con: {
          value: number | null;
        };
        cha: {
          value: number | null;
        };
      };
      encumbrance: {
        max: number | null;
        forcemax: number | null;
      };
    };
    monster: {
      _schemaVersion: number | null;
      isNew: boolean;
      retainer: {
        enabled: boolean;
        loyalty: number | null;
        wage: string;
        managerid: string;
        category: string;
        quantity: number | null;
      };
      hp: {
        hd: string;
        value: number | null;
        max: number | null;
        bhr: string;
      };
      ac: {
        value: number | null;
        mod: number | null;
      };
      damage: {
        mod: {
          missile: number | null;
          melee: number | null;
        };
      };
      attack: {
        throw: number | null;
        mod: {
          missile: number | null;
          melee: number | null;
        };
      };
      movement: {
        base: number | null;
        mod: number | null;
        value: string;
      };
      initiative: {
        value: number | null;
        mod: number | null;
      };
      surprise: {
        surpriseothers: number | null;
        avoidsurprise: number | null;
      };
      saves: {
        paralysis: {
          value: number | null;
        };
        death: {
          value: number | null;
        };
        blast: {
          value: number | null;
        };
        implements: {
          value: number | null;
        };
        spell: {
          value: number | null;
        };
      };
      save: {
        mod: number | null;
      };
      spells: {
        1: {
          max: number | null;
        };
        2: {
          max: number | null;
        };
        3: {
          max: number | null;
        };
        4: {
          max: number | null;
        };
        5: {
          max: number | null;
        };
        6: {
          max: number | null;
        };
        enabled: boolean;
      };
      details: {
        biography: string;
        alignment: string;
        xp: number | null;
        treasure: {
          table: string;
          type: string;
        };
        appearing: {
          d: string;
          w: string;
        };
        morale: number | null;
      };
      attacks: string;
    };
  };
  Item: {
    item: {
      _schemaVersion: number | null;
      description: string | null;
      cost: number | null;
      weight6: number | null;
      subtype: string;
      quantity: {
        value: number | null;
      };
      charges: {
        value: number | null;
        max: number | null;
      };
    };
    weapon: {
      _schemaVersion: number | null;
      description: string | null;
      cost: number | null;
      weight6: number | null;
      range: {
        short: number | null;
        medium: number | null;
        long: number | null;
      };
      favorite: boolean;
      pattern: string;
      bonus: {
        attack: number | null;
        damage: number | null;
      };
      equipped: boolean;
      counter: {
        value: number | null;
        max: number | null;
      };
      size: string;
      category: string;
      melee: boolean;
      missile: boolean;
      save: string;
      special: {
        cleave: boolean;
        entangling: boolean;
        flexible: boolean;
        handy: boolean;
        impact: boolean;
        incapacitating: boolean;
        long: boolean;
        mounted: boolean;
        silver: boolean;
        slow: boolean;
        thrown: boolean;
      };
      cleaveLimit: {
        numeric: number | null;
        addStrMod: boolean;
      };
      damage: {
        base: {
          formula: string;
          types: Set<string>;
          extraordinary: boolean;
        };
        alternate: {
          formula: string;
          types: Set<string>;
          extraordinary: boolean;
        };
      };
      customTags: Set<string>;
    };
    armor: {
      _schemaVersion: number | null;
      description: string | null;
      cost: number | null;
      weight6: number | null;
      ac: {
        value: number | null;
      };
      type: string;
      equipped: boolean;
    };
    spell: {
      _schemaVersion: number | null;
      description: string | null;
      favorite: boolean;
      lvl: number | null;
      class: string;
      duration: string;
      range: string;
      roll: string;
      memorized: number | null;
      cast: number | null;
      save: string;
    };
    ability: {
      _schemaVersion: number | null;
      description: string | null;
      proficiencytype: string;
      favorite: boolean;
      pattern: string;
      requirements: string;
      roll: string;
      rollType: string;
      rollTarget: number | null;
      blindroll: boolean;
      save: string;
    };
    language: {
      _schemaVersion: number | null;
      description: string | null;
    };
    money: {
      _schemaVersion: number | null;
      description: string | null;
      coppervalue: number;
      quantity: number;
      quantitybank: number;
      unitweight: number;
      totalvalue: number;
    };
    bundle: {
      _schemaVersion: number | null;
      description: string | null;
      itemList: Array<{
        id: string | null;
        uuid: string | null;
        quantity: number | null;
        name: string;
        img: string;
        type: string;
        inCompendium: boolean;
      }>;
    };
  };
}
