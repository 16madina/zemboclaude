// Visages des joueurs d'entraînement (robots) des jeux : ce ne sont pas des membres de Zembo.
// Elena : repo zembolounge ; les autres : Unsplash, licence gratuite.
const FACES: Record<string, { name: string; photo: number }> = {
  elena: { name: 'Elena', photo: require('../../assets/world/elena.jpg') },
  moussa: { name: 'Moussa', photo: require('../../assets/world/moussa.jpg') },
  awa: { name: 'Awa', photo: require('../../assets/world/awa-dakar.jpg') },
  chloe: { name: 'Chloé', photo: require('../../assets/world/chloe.jpg') },
  kenji: { name: 'Kenji', photo: require('../../assets/world/kenji.jpg') },
};

export const findPerson = (id: string) => FACES[id];
